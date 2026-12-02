"""Exercise the inspector and fallback UI using both graph API shapes."""

import asyncio
from pathlib import Path

from aiohttp import web
from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[1]

PAGE = """<!doctype html><html lang="en"><title>Connections test host</title>
<div id="sidebar"></div>
<div id="canvas-host" style="position:relative;width:250px;height:140px">
  <canvas width="250" height="140"></canvas>
</div>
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
const loader = { id: 1, title: 'Load Image', boundingRect: [8, 23, 35, 38], outputs: [{ name: 'IMAGE', links: [9] }] };
const save = { id: 2, title: 'Save Image', boundingRect: [95, 30, 50, 78], inputs: [{ name: 'images', link: 9 }],
  outputs: [{ name: 'IMAGE', links: [10] }] };
const preview = { id: 3, title: 'Preview Image', boundingRect: [185, 68, 35, 44], inputs: [{ name: 'images', link: 10 }] };
const path = (y) => {
  const wire = new Path2D();
  wire.moveTo(20, y);
  wire.lineTo(220, y);
  return wire;
};
const links = {
  9: { id: 9, origin_id: 1, origin_slot: 0, target_id: 2, target_slot: 0, type: 'IMAGE', path: path(45),
    _pos: [120, 45], _centreAngle: 0 },
  10: { id: 10, origin_id: 2, origin_slot: 0, target_id: 3, target_slot: 0, type: 'IMAGE', path: path(90),
    _pos: [120, 90], _centreAngle: 0 },
};
const graph = { getNodeById: (id) => ({ 1: loader, 2: save, 3: preview })[id] };
const canvas = {
  graph,
  canvas: document.querySelector('#canvas-host canvas'),
  ds: { scale: 1, offset: [0, 0] },
  centerOnNode(node) { window.centeredOn = node.id; },
  renderLink(ctx, start, end, link) {
    ctx.stroke(link.path);
  },
  drawConnections(ctx) {
    ctx.lineWidth = 4;
    for (const link of Object.values(links)) this.renderLink(ctx, null, null, link);
  },
  setDirty() {
    const ctx = this.canvas.getContext('2d');
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.drawConnections(ctx);
  },
};
canvas.setDirty();
if (legacy) {
  graph.links = links;
  canvas.selected_nodes = { 2: save };
  canvas.selectNode = (node) => { canvas.selected_nodes = { [node.id]: node }; };
} else {
  graph.getLink = (id) => links[id];
  canvas.animateToBounds = (bounds, options) => { window.framed = { bounds, options }; };
  canvas.selectedItems = new Set([save]);
  canvas.selectItems = (items) => { canvas.selectedItems = new Set(items); };
}
if (location.search.includes('subgraph')) {
  const imageA = { id: 5, title: 'Resize Image', inputs: [{ name: 'image', link: 61 }] };
  const imageB = { id: 6, title: 'Inspect Image', inputs: [{ name: 'image', link: 62 }] };
  const wire = (id) => ({ origin_id: -10, origin_slot: 0, target_id: id, target_slot: 0, type: 'IMAGE' });
  preview.title = 'Image Tools';
  graph.nodes = [loader, save, preview];
  const child = {
    rootGraph: graph,
    nodes: [imageA, imageB],
    getNodeById: (id) => ({5: imageA, 6: imageB})[id],
    getLink: (id) => ({61: wire(5), 62: wire(6)})[id],
    inputNode: { slots: [{name: 'images', linkIds: [61, 62]}] },
  };
  preview.subgraph = child;
  canvas.setGraph = (next) => { canvas.graph = next; canvas.selectedItems = new Set(); };
  canvas.openSubgraph = (next, fromNode) => {
    const closingGraph = canvas.graph;
    canvas.setGraph(next);
    canvas.canvas.dispatchEvent(new CustomEvent('subgraph-opened', {
      detail: { subgraph: next, closingGraph, fromNode },
    }));
  };
}
if (location.search.includes('skip')) {
  save.mode = 4;
  loader.getOutputPos = () => [20, 25];
  preview.getInputPos = () => [220, 25];
  const source = {id: 4, outputs: [{links: [11]}]};
  const target = {id: 5, inputs: [{link: 11}]};
  links[11] = {id: 11, origin_id: 4, origin_slot: 0, target_id: 5, target_slot: 0, path: path(120)};
  graph.nodes = [loader, save, preview, source, target];
  graph.getNodeById = (id) => graph.nodes.find((node) => node.id === id);
  if (legacy) canvas.selectNode(preview);
  else canvas.selectItems([preview]);
  canvas.setDirty();
  window.changeIntermediateMode = (mode) => { save.mode = mode; };
}
if (location.search.includes('set-get')) {
  loader.type = 'SetNode';
  loader.title = 'Set ref_image';
  loader.widgets = [{value: 'ref_image'}];
  loader.findGetters = () => [save, inside];
  loader.outputs = [];
  save.type = 'GetNode';
  save.title = 'Get ref_image';
  save.widgets = [{value: 'ref_image'}];
  save.findSetter = () => loader;
  save.inputs = [];
  save.outputs = [];
  preview.title = 'Image Tools';
  preview.inputs = [];
  const inside = {id: 7, type: 'GetNode', title: 'Get ref_image',
    widgets: [{value: 'ref_image'}], findSetter: () => loader, boundingRect: [95,30,50,78]};
  graph.nodes = [loader, save, preview];
  const child = {rootGraph: graph, nodes: [inside], getNodeById: (id) => id === 7 ? inside : null};
  preview.subgraph = child;
  delete links[9];
  delete links[10];
  const select = legacy ? (node) => canvas.selectNode(node) : (node) => canvas.selectItems([node]);
  select(loader);
  canvas.setGraph = (next) => {
    canvas.graph = next;
    if (legacy) canvas.selected_nodes = {};
    else canvas.selectedItems = new Set();
  };
  canvas.openSubgraph = (next, fromNode) => {
    const closingGraph = canvas.graph;
    canvas.setGraph(next);
    canvas.canvas.dispatchEvent(new CustomEvent('subgraph-opened', {
      detail: {subgraph: next, closingGraph, fromNode},
    }));
  };
  window.renameGetter = (value) => { save.widgets[0].value = value; };
  canvas.setDirty();
}
window.enableWireStyle = (mode, marker) => {
  canvas.links_render_mode = mode;
  canvas.linkMarkerShape = marker;
  if (location.search.includes('skip')) preview.getInputPos = () => [220, 75];
  canvas.setDirty();
};
window.framingResult = () => window.framed ?? { scale: canvas.ds.scale, offset: canvas.ds.offset };
window.pixel = (selector, y) => {
  const layer = document.querySelector(selector);
  if (!layer) return 0;
  const ratio = layer.width / layer.clientWidth;
  return layer.getContext('2d').getImageData(120 * ratio, y * ratio, 1, 1).data[3];
};
window.rgba = (x, y) => {
  const layer = document.querySelector('.abg-connections-overlay');
  if (!layer) return [];
  const ratio = layer.width / layer.clientWidth;
  return Array.from(layer.getContext('2d').getImageData(x * ratio, y * ratio, 1, 1).data);
};
window.disconnect = () => { loader.outputs[0].links = []; save.inputs[0].link = null; delete links[9]; };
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
                await expect(panel.get_by_text("IMAGE · IMAGE · Node #1")).to_be_visible()
                await expect(panel.locator('[title="Link #9"]')).to_be_visible()
                await expect(panel.get_by_role("button", name="Back")).to_be_disabled()
                await panel.get_by_role("button", name="Load Image IMAGE · IMAGE · Node #1").click()
                await page.wait_for_function("window.pixel('.abg-connections-overlay', 45) > 0")
                assert await page.evaluate("window.pixel('#canvas-host canvas', 90)") > 0

                await page.wait_for_function("window.rgba(4, 41)[3] > 0 && window.rgba(91, 65)[3] > 0")
                assert await page.evaluate("window.rgba(4, 41).slice(0, 3)") == [81, 217, 255]
                input_focus = panel.get_by_role("button", name="Focus connection to Load Image, node #1")
                output_focus = panel.get_by_role("button", name="Focus connection to Preview Image, node #3")
                pin = panel.get_by_role("button", name="Pin focused", exact=True)
                unpin = panel.get_by_role("button", name="Unpin focused", exact=True)
                await expect(pin).to_be_disabled()
                await input_focus.click()
                await expect(input_focus).to_have_attribute("aria-pressed", "true")
                assert await page.evaluate("window.pixel('#canvas-host canvas', 90)") == 0
                await output_focus.click()
                await page.wait_for_function(
                    "window.pixel('.abg-connections-overlay', 45) > 0 && "
                    "window.pixel('.abg-connections-overlay', 90) > 0"
                )
                await expect(input_focus).to_have_attribute("aria-pressed", "true")
                await expect(output_focus).to_have_attribute("aria-pressed", "true")
                assert await page.evaluate("window.rgba(181, 105).slice(0, 3)") == [255, 159, 117]
                await output_focus.click()
                await expect(output_focus).to_have_attribute("aria-pressed", "false")
                await page.wait_for_function("window.pixel('.abg-connections-overlay', 90) == 0")
                assert await page.evaluate("window.pixel('#canvas-host canvas', 90)") == 0

                await output_focus.click()
                await pin.click()
                await expect(unpin).to_be_enabled()
                await expect(panel.get_by_text("Pinned", exact=False)).to_have_count(2)
                await unpin.click()
                await expect(panel.get_by_text("Pinned", exact=False)).to_have_count(0)
                await pin.click()
                await input_focus.click()
                await output_focus.click()
                await expect(pin).to_be_disabled()
                await expect(panel.get_by_text("Pinned", exact=False)).to_have_count(2)
                assert await page.evaluate("window.pixel('#canvas-host canvas', 90)") > 0

                await panel.get_by_role("button", name="Go to Load Image, node #1").click()
                await expect(panel.get_by_role("heading", name="Outputs (1)")).to_be_visible()
                assert await page.evaluate("window.centeredOn") == 1
                await page.wait_for_function(
                    "window.pixel('.abg-connections-overlay', 45) > 0 && "
                    "window.pixel('.abg-connections-overlay', 90) > 0"
                )
                await panel.get_by_role("button", name="Back").click()
                await expect(panel.get_by_text("Save Image · Node #2")).to_be_visible()
                await expect(panel.get_by_text("Pinned", exact=False)).to_have_count(2)
                await output_focus.click()
                await unpin.click()
                await expect(panel.get_by_text("IMAGE · IMAGE · Node #1 · Pinned", exact=True)).to_be_visible()
                await expect(panel.get_by_text("images · IMAGE · Node #3", exact=True)).to_be_visible()
                await panel.get_by_role("button", name="Forward").click()
                await expect(panel.get_by_text("Load Image · Node #1")).to_be_visible()
                clear = panel.get_by_role("button", name="Clear")
                await clear.click()
                await expect(clear).to_be_disabled()
                await expect(page.locator(".abg-connections-overlay")).to_have_count(0)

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
            for mode in ("modern", "legacy"):
                page = await browser.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                await page.goto(f"http://127.0.0.1:{port}/?{mode}&skip")
                await page.get_by_role("tab", name="Connections").click()
                panel = page.get_by_role("tabpanel", name="Connections")
                skip = panel.get_by_role("button", name="Skip inactive nodes", exact=True)
                await expect(skip).to_have_attribute("aria-pressed", "false")
                await expect(panel.get_by_text("Bypassed", exact=True)).to_be_visible()
                await expect(panel.get_by_role("button", name="Go to Save Image, node #2")).to_be_visible()
                await skip.click()
                await expect(skip).to_have_attribute("aria-pressed", "true")
                await expect(panel.get_by_text("Via Save Image (bypassed)", exact=True)).to_be_visible()
                await expect(panel.get_by_role("button", name="Go to Load Image, node #1")).to_be_visible()
                await page.wait_for_function("window.rgba(24, 25)[3] > 0")
                assert await page.evaluate("window.pixel('#canvas-host canvas', 45)") == 0
                assert await page.evaluate("window.pixel('#canvas-host canvas', 90)") == 0
                assert await page.evaluate("window.pixel('#canvas-host canvas', 120)") > 0

                await page.evaluate("window.changeIntermediateMode(2)")
                await expect(panel.get_by_text("Via Save Image (muted) · Visual only", exact=True)).to_be_visible()
                await panel.get_by_role("button", name="Focus connection to Load Image, node #1").click()
                await expect(panel.get_by_role("button", name="Pin focused", exact=True)).to_be_enabled()
                await panel.get_by_role("button", name="Go to Load Image, node #1").click()
                await expect(panel.get_by_text("Load Image · Node #1")).to_be_visible()
                await expect(panel.get_by_role("button", name="Go to Preview Image, node #3")).to_be_visible()

                await skip.click()
                await expect(skip).to_have_attribute("aria-pressed", "false")
                await expect(panel.get_by_role("button", name="Go to Save Image, node #2")).to_be_visible()
                await expect(page.locator(".abg-connections-overlay")).to_have_count(0)
                assert await page.evaluate("window.pixel('#canvas-host canvas', 45)") > 0
                assert await page.evaluate("window.pixel('#canvas-host canvas', 90)") > 0
                assert not errors, errors
                await page.close()
            for mode in ("modern", "legacy"):
                page = await browser.new_page()
                await page.goto(f"http://127.0.0.1:{port}/?{mode}&skip")
                await page.get_by_role("tab", name="Connections").click()
                panel = page.get_by_role("tabpanel", name="Connections")
                frame = panel.get_by_role("button", name="Frame marked", exact=True)
                await expect(frame).to_be_disabled()

                await page.evaluate("window.enableWireStyle(0, 2)")
                await panel.get_by_role("button", name="Focus connection to Save Image, node #2").click()
                await page.wait_for_function("window.rgba(117, 93)[3] === 255")
                await panel.get_by_role("button", name="Focus connection to Save Image, node #2").click()

                await panel.get_by_role("button", name="Skip inactive nodes", exact=True).click()
                await page.wait_for_function("window.rgba(123, 47)[3] > 0")
                assert await page.evaluate("window.rgba(88, 25)[3]") > 0
                assert await page.evaluate("window.rgba(88, 41)[3]") == 0
                await page.evaluate("window.enableWireStyle(1, 2)")
                await page.wait_for_function("window.rgba(88, 41)[3] > 0")
                assert await page.evaluate("window.rgba(88, 25)[3]") == 0
                await page.evaluate("window.enableWireStyle(2, 2)")
                await page.wait_for_function("window.rgba(88, 41)[3] == 0")

                await panel.get_by_role("button", name="Focus connection to Load Image, node #1").click()
                await panel.get_by_role("button", name="Pin focused", exact=True).click()
                await panel.get_by_role("button", name="Focus connection to Load Image, node #1").click()
                await expect(frame).to_be_enabled()
                await frame.click()
                result = await page.evaluate("window.framingResult()")
                if mode == "modern":
                    assert result["bounds"] == [8, 23, 212, 89]
                    assert result["options"]["viewport"] == [0, 0, 250, 140]
                else:
                    assert result["scale"] < 1
                    assert result["offset"] != [0, 0]
                await expect(panel.get_by_text("Preview Image · Node #3", exact=True)).to_be_visible()
                await page.close()

            for mode in ("modern", "legacy"):
                page = await browser.new_page()
                errors = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                await page.goto(f"http://127.0.0.1:{port}/?{mode}&set-get")
                await page.get_by_role("tab", name="Connections").click()
                panel = page.get_by_role("tabpanel", name="Connections")
                await expect(panel.get_by_role("heading", name="Get/Set pairings (2)")).to_be_visible()
                await expect(panel.get_by_text("Channel · ref_image", exact=True)).to_be_visible()
                await panel.get_by_role("button", name="Get ref_image Node #2", exact=True).click()
                await page.wait_for_function("window.rgba(4, 41)[3] > 0 && window.rgba(91, 65)[3] > 0")
                assert await page.evaluate("window.rgba(70, 50)[3]") == 0
                await page.evaluate("window.renameGetter('other_image')")
                await expect(panel.get_by_role("heading", name="Get/Set pairings (1)")).to_be_visible()
                await expect(page.locator(".abg-connections-overlay")).to_have_count(0)
                await panel.get_by_role("button", name="Get ref_image Node #7 · Image Tools", exact=True).click()
                await page.wait_for_function("window.rgba(4, 41)[3] > 0 && window.rgba(181, 105)[3] > 0")
                await panel.get_by_role("button", name="Go to Get ref_image · Image Tools, node #7").click()
                await expect(panel.get_by_text("Get ref_image · Node #7", exact=True)).to_be_visible()
                await panel.get_by_role("button", name="Go to Set ref_image, node #1").click()
                await expect(panel.get_by_text("Set ref_image · Node #1", exact=True)).to_be_visible()
                assert not errors, errors
                await page.close()

            page = await browser.new_page()
            await page.goto(f"http://127.0.0.1:{port}/?modern&subgraph")
            await page.get_by_role("tab", name="Connections").click()
            panel = page.get_by_role("tabpanel", name="Connections")
            await expect(panel.get_by_text("2 destinations")).to_be_visible()
            await panel.locator("summary").click()
            await panel.get_by_role("button", name="Go to Inspect Image · Image Tools, node #6").click()
            await expect(panel.get_by_text("Inspect Image · Node #6")).to_be_visible()
            await expect(panel.get_by_role("button", name="Go to Save Image, node #2")).to_be_visible()
            await panel.get_by_role("button", name="Back").click()
            await expect(panel.get_by_text("Save Image · Node #2")).to_be_visible()
            await panel.get_by_role("button", name="Forward").click()
            await expect(panel.get_by_text("Inspect Image · Node #6")).to_be_visible()
            await panel.get_by_role("button", name="Go to Save Image, node #2").click()
            await expect(panel.get_by_text("Save Image · Node #2")).to_be_visible()
            await browser.close()
    finally:
        await runner.cleanup()


if __name__ == "__main__":
    asyncio.run(run())
