"""Exercise the inspector and fallback UI using both graph API shapes."""

import asyncio
from pathlib import Path

from aiohttp import web
from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]

PAGE = """<!doctype html><html lang="en"><title>Connections test host</title>
<div id="sidebar"></div>
<div data-testid="properties-panel">
  <section><div role="tablist">
    <button role="tab" aria-selected="true" data-testid="panel-tab-parameters">Parameters</button>
    <button role="tab" aria-selected="false" data-testid="panel-tab-settings">Settings</button>
  </div></section>
  <div id="native-content">Native panel</div>
</div>
<script type="module" src="/extensions/ABG/js/connections.js"></script>
</html>"""

APP = """
const legacy = location.search.includes('legacy');
const loader = { id: 1, title: 'Load Image', outputs: [{ name: 'IMAGE', links: [9] }] };
const save = { id: 2, title: 'Save Image', inputs: [{ name: 'images', link: 9 }] };
const links = { 9: { origin_id: 1, origin_slot: 0, target_id: 2, target_slot: 0, type: 'IMAGE' } };
const graph = { getNodeById: (id) => ({ 1: loader, 2: save })[id] };
const canvas = { graph, centerOnNode(node) { window.centeredOn = node.id; } };
if (legacy) {
  graph.links = links;
  canvas.selected_nodes = { 2: save };
  canvas.selectNode = (node) => { canvas.selected_nodes = { [node.id]: node }; };
} else {
  graph.getLink = (id) => links[id];
  canvas.selectedItems = new Set([save]);
  canvas.selectItems = (items) => { canvas.selectedItems = new Set(items); };
}
window.disconnect = () => { loader.outputs[0].links = []; save.inputs[0].link = null; };
export const app = {
  canvas,
  extensionManager: {
    registerSidebarTab(tab) {
      const sidebar = document.querySelector('#sidebar');
      sidebar.hidden = true;
      tab.render(sidebar);
    }
  },
  registerExtension(extension) { extension.setup(); },
};
"""


async def run():
    server = web.Application()

    async def page_handler(request):
        return web.Response(text=PAGE, content_type="text/html")

    async def app_module(request):
        return web.Response(text=APP, content_type="text/javascript")

    server.router.add_get("/", page_handler)
    server.router.add_get("/scripts/app.js", app_module)
    server.router.add_static("/extensions/ABG/", ROOT / "web")
    runner = web.AppRunner(server)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = runner.addresses[0][1]

    try:
        async with async_playwright() as playwright:
            chrome = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
            options = {"executable_path": str(chrome)} if chrome.exists() else {}
            browser = await playwright.chromium.launch(**options)
            for mode in ("modern", "legacy"):
                page = await browser.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                await page.goto(f"http://127.0.0.1:{port}/?{mode}")
                tab = page.get_by_role("tab", name="Connections")
                await tab.click()
                panel = page.get_by_role("tabpanel", name="Connections")
                await expect(panel.get_by_role("heading", name="Inputs (1)")).to_be_visible()
                await expect(panel.get_by_text("IMAGE · Node #1 · Link #9")).to_be_visible()
                await expect(page.locator("#native-content")).to_be_hidden()
                await panel.get_by_role("button", name="Go to Load Image, node #1").click()
                await expect(panel.get_by_role("heading", name="Outputs (1)")).to_be_visible()
                assert await page.evaluate("window.centeredOn") == 1

                await page.evaluate("window.disconnect()")
                await expect(panel.get_by_text("No connected outputs.")).to_be_visible()
                await page.get_by_role("tab", name="Settings").click()
                await expect(panel).to_be_hidden()
                await expect(page.locator("#native-content")).to_be_visible()
                await page.evaluate(
                    "document.querySelector('[data-testid=properties-panel]').remove();"
                    "document.querySelector('#sidebar').hidden = false;"
                )
                await expect(page.locator("#sidebar").get_by_text("Load Image · Node #1")).to_be_visible()
                assert not errors, errors
                await page.close()
            await browser.close()
    finally:
        await runner.cleanup()


if __name__ == "__main__":
    asyncio.run(run())
