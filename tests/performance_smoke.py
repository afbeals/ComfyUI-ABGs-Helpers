"""Exercise the performance extension in Chrome with a small ComfyUI settings adapter."""

import asyncio
import os
from pathlib import Path

from aiohttp import web
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
HOST = """<!doctype html><html lang="en"><meta charset="utf-8"><title>Performance settings fixture</title>
<style>
body{background:#18191d; color:#eef0f5; font:15px system-ui; margin:24px}
body::before{content:''; position:fixed; inset:0; z-index:-1; background:radial-gradient(#333644 1px, transparent 1px) 0 0/21px 21px}
button, textarea{background:#20222b;color:#eef0f5;border:1px solid #4e5268;border-radius:6px;padding:8px;font:inherit}
button:not(:disabled){cursor:pointer}
button:disabled{opacity:.5}
dialog{color:inherit;background:#252732;border:1px solid #444857;border-radius:10px;padding:24px;width:560px}
dialog::backdrop{background:#101118c7}
dialog label{display:flex;align-items:center;justify-content:space-between;gap:16px;background:#2b2e39;padding:14px;border-radius:6px}
h2{margin-top:0}
small{color:#b1b5c6}
</style>
<button id="settings">Settings</button> <button id="measure-command">Measure UI responsiveness</button>
<dialog id="settings-dialog" aria-labelledby="settings-title"><h2 id="settings-title">Settings</h2>
  <p id="settings-path"></p><label><span>Enable performance tools</span><input type="checkbox" role="switch"></label>
  <p><small>ComfyUI settings fixture</small></p><form method="dialog"><button>Done</button></form></dialog>
<script type="module" src="/extensions/ABG/js/performance.js"></script></html>"""
APP = """
const settingId = 'ABG.Helpers.Performance.Enabled';
const values = {
  'Comfy.LinkRenderMode': 2,
  'Comfy.Appearance.DisableAnimations': false,
  'Comfy.Execution.PreviewMethod': 'default',
  ...JSON.parse(sessionStorage.getItem('hostSettings') || '{}'),
};
let extension;
const setting = {
  get(key) { return values[key]; },
  async set(key, value) {
    values[key] = value;
    sessionStorage.setItem('hostSettings', JSON.stringify(values));
    if (key === settingId) extension.settings[0].onChange(value);
  },
};
export const app = {
  canvas: { graph: { nodes: Array.from({length: 1000}, (_, id) => ({id})) } },
  extensionManager: { setting },
  async registerExtension(candidate) {
    extension = candidate;
    const spec = extension.settings[0];
    values[settingId] ??= spec.defaultValue;
    const input = document.querySelector('input');
    input.checked = values[settingId];
    input.onchange = () => setting.set(settingId, input.checked);
    document.querySelector('#settings').onclick = () => document.querySelector('#settings-dialog').showModal();
    document.querySelector('#measure-command').onclick = extension.commands[0].function;
    document.querySelector('#settings-path').textContent = spec.category.slice(0, 2).join(' → ');
    await extension.setup();
    window.hostSetting = setting;
  },
};
"""


async def run():
    def page(_request):
        return web.Response(text=HOST, content_type="text/html")

    def app(_request):
        return web.Response(text=APP, content_type="text/javascript")

    server = web.Application()
    server.router.add_get("/", page)
    server.router.add_get("/scripts/app.js", app)
    server.router.add_static("/extensions/ABG/", ROOT / "web")
    runner = web.AppRunner(server)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    url = f"http://127.0.0.1:{site._server.sockets[0].getsockname()[1]}"
    captures = os.environ.get("ABG_CAPTURE_DIR")
    try:
        async with async_playwright() as playwright:
            options = {"headless": True}
            chrome = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
            if chrome.exists():
                options["executable_path"] = str(chrome)
            browser = await playwright.chromium.launch(**options)
            page = await browser.new_page(viewport={"width": 1100, "height": 760})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            await page.goto(url)
            await page.wait_for_function("window.hostSetting")
            await page.locator("#measure-command").click()
            assert await page.locator(".abg-performance").count() == 0

            await page.locator("#settings").click()
            toggle = page.get_by_role("switch", name="Enable performance tools")
            assert not await toggle.is_checked()
            await toggle.check()
            if captures:
                await page.screenshot(path=str(Path(captures) / "performance-settings.png"))
            await page.get_by_role("button", name="Done").click()
            await page.locator("#measure-command").click()
            panel = page.get_by_role("dialog", name="ABGs Helpers Performance")
            await panel.get_by_role("button", name="Hide wires").click()
            await panel.get_by_role("status").filter(has_text="trial active").wait_for()
            assert await page.evaluate("hostSetting.get('Comfy.LinkRenderMode')") == -1
            assert await panel.get_by_role("button", name="Reduce animations").is_disabled()
            await panel.get_by_role("button", name="End trial").click()
            assert await page.evaluate("hostSetting.get('Comfy.LinkRenderMode')") == 2

            await panel.get_by_role("button", name="Hide wires").click()
            await page.evaluate("hostSetting.set('Comfy.LinkRenderMode', 1)")
            await panel.get_by_role("button", name="End trial").click()
            assert await page.evaluate("hostSetting.get('Comfy.LinkRenderMode')") == 1

            await panel.get_by_role("button", name="Disable live previews").click()
            await page.reload()
            await page.wait_for_function("window.hostSetting")
            assert await page.evaluate("hostSetting.get('Comfy.Execution.PreviewMethod')") == "default"

            await page.locator("#measure-command").click()
            if captures:
                await panel.get_by_role("button", name="Measure for 20 seconds").click()
                await panel.get_by_role("status").filter(has_text="Measurement complete.").wait_for(timeout=30000)
                assert "Current graph nodes: 1000" in await panel.get_by_role("textbox").input_value()
                await panel.screenshot(path=str(Path(captures) / "performance-tools.png"))
            await panel.get_by_role("button", name="Reduce animations").click()
            await page.evaluate("hostSetting.set('ABG.Helpers.Performance.Enabled', false)")
            await panel.wait_for(state="hidden")
            assert await page.evaluate("hostSetting.get('Comfy.Appearance.DisableAnimations')") is False
            await browser.close()
            assert not errors, errors
            print("Performance smoke passed: opt-in, trial isolation, disable, reload recovery, and manual changes.")
    finally:
        await runner.cleanup()


if __name__ == "__main__":
    asyncio.run(run())
