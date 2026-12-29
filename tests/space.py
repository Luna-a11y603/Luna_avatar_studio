# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Build the Muse space of a character on a stand-in for Muse's SDK, and use it in a browser.

  uv run --with playwright --with pillow python tests/space.py [model]

Needs bun, node and Chromium. The first run fetches muse-talk and npm packages. Pictures go to work/space-test/.
"""
import json
import os
import shutil
import subprocess
import sys
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
HERE = ROOT / "tests" / "space"
KEY = sys.argv[1] if len(sys.argv) > 1 else "pink-hoodie"
WORK = ROOT / "work" / "space-test"
SPACE = WORK / KEY
FILES = {
    "node_modules/@hatch/space-sdk/package.json": json.dumps({"name": "@hatch/space-sdk", "type": "module", "exports": {
        ".": "./index.ts", "./fields": "./fields.ts", "./build": "./build.ts"}}),
    # Versions and compiler rules as in a space that Muse made (December 2026).
    "package.json": json.dumps({"name": "space-test", "type": "module", "dependencies": {
        "chibi-runtime": "0.4.0", "drizzle-orm": "0.45.2", "react": "19.2.5", "react-dom": "19.2.5", "zod": "4.4.3"},
        "devDependencies": {"@types/bun": "1.4.2", "@types/react": "19.2.14", "@types/react-dom": "19.2.3", "typescript": "5.6.3"}}),
    "tsconfig.json": json.dumps({"compilerOptions": {
        "target": "ES2022", "module": "Preserve", "moduleDetection": "force", "moduleResolution": "bundler", "allowJs": True,
        "verbatimModuleSyntax": True, "noEmit": True, "strict": True, "noUnusedLocals": True, "noUnusedParameters": True,
        "noFallthroughCasesInSwitch": True, "noUncheckedIndexedAccess": True, "noImplicitOverride": True, "esModuleInterop": True,
        "skipLibCheck": True, "isolatedModules": True, "lib": ["ES2022", "DOM"], "jsx": "react-jsx", "types": ["bun", "react", "react-dom"],
        "paths": {"@space/privileged": ["./server/src/privileged.ts"]}}, "include": ["client/src", "server/src"]}),
    "client/index.html": '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
                         '<link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="./src/main.tsx"></script></body></html>',
    "client/src/globals.d.ts": 'declare module "*.webp" { const src: string; export default src; }',
    "client/src/main.tsx": """import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Widget } from "./Widget";
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="hatch-space-root" data-hatch-space-root>
      {location.hash === "#hatch_view=widget" ? <Widget /> : <App />}
    </div>
  </StrictMode>,
);
""",
}


# Ears without the recognition model, which is not fetched here: it "hears" a sentence after half a second of sound.
EARS = """
let heard = 0, muted = false;
self.onmessage = ({ data }) => {
  if (data.type === "load") postMessage({ type: "ready" });
  if (data.type === "mute") { muted = data.value; heard = 0; }
  if (data.type === "port") data.port.onmessage = () => {
    if (muted) return;
    heard += 1;
    if (heard === 6) postMessage({ type: "partial", text: "会議が" });
    if (heard === 12) { heard = -1e9; postMessage({ type: "final", text: "会議が三つも続いてさ" }); }
  };
};
"""


def call(browser, base: str, problems: list) -> None:
    context = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, permissions=["microphone"])
    page = context.new_page()
    page.on("pageerror", lambda e: problems.append(str(e)))
    page.route("**/ears.worker.data", lambda r: r.fulfill(body=EARS, content_type="text/javascript"))
    page.goto(base)
    page.wait_for_selector(".live-stage[data-ready=true]")
    state = page.locator(".call-state")
    turns = lambda: page.evaluate("fetch('./api/getState',{method:'POST',body:'{}'}).then(r=>r.json()).then(s=>s.turns.length)")
    before = turns()
    page.get_by_role("button", name="通話する").click()
    page.wait_for_selector(".call-state.is-open")
    page.wait_for_function("() => document.querySelector('.call-detail').innerText.includes('会議が')")
    page.screenshot(path=WORK / "call.png")
    # What was heard is sent by itself, and answered aloud.
    page.wait_for_selector(".call-state.is-waiting")
    page.wait_for_selector(".call-state.is-speaking", timeout=15000)
    page.wait_for_function("() => +document.querySelector('canvas').dataset.mouth > .15")
    page.screenshot(path=WORK / "call-reply.png")
    # A touch interrupts her, and she listens again: the next sentence is heard.
    page.mouse.click(195, 420)
    page.wait_for_selector(".call-state.is-open")
    page.wait_for_selector(".call-state.is-waiting")
    assert turns() == before + 2
    page.wait_for_selector(".call-state.is-speaking", timeout=15000)
    page.get_by_role("button", name="通話を終わる").click()
    page.wait_for_selector(".composer")
    page.wait_for_timeout(2500)
    assert state.count() == 0 and turns() == before + 2, "heard something after hanging up"
    # Where the host gives no microphone, the call says so.
    page.route("**/frame", lambda r: r.fulfill(content_type="text/html", body=f'<iframe src="{base}" allow="microphone \'none\'" style="width:360px;height:700px"></iframe>'))
    page.goto(base + "/frame")
    frame = page.frame_locator("iframe")
    frame.get_by_role("button", name="通話する").click()
    frame.get_by_text("スマホの Muse アプリで開くと通話できます").wait_for()
    context.close()


def build() -> None:
    package = WORK / "package"
    subprocess.run([sys.executable, str(ROOT / "scripts" / "make_space.py"), KEY, "--out", str(package)], check=True, stdout=subprocess.DEVNULL)
    shutil.rmtree(SPACE, ignore_errors=True)
    shutil.copytree(package / "template", SPACE)
    sdk = SPACE / "node_modules" / "@hatch" / "space-sdk"
    shutil.copytree(HERE / "sdk", sdk)
    for name, text in FILES.items():
        (SPACE / name).write_text(text, encoding="utf-8")
    shutil.copy(HERE / "api.ts", SPACE / "client" / "src")
    shutil.copy(HERE / "serve.ts", SPACE)
    run = lambda *cmd: subprocess.run(cmd, cwd=SPACE, check=True)
    run("bun", "install", "--silent")
    run("node_modules/.bin/tsc", "-p", ".")
    run("bun", "client/build.mjs")


def main() -> None:
    build()
    lines = json.loads((WORK / "package" / "tools" / "lines.json").read_text(encoding="utf-8")) if (WORK / "package" / "tools" / "lines.json").exists() else None
    server = subprocess.Popen(["bun", "serve.ts"], cwd=SPACE, stdout=subprocess.PIPE, text=True)
    try:
        base = server.stdout.readline().strip()
        with sync_playwright() as p:
            chrome = "/opt/pw-browsers/chromium"
            browser = p.chromium.launch(channel="chrome", args=["--use-fake-device-for-media-stream", "--autoplay-policy=user-gesture-required", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
                                        **({"executable_path": chrome} if os.path.exists(chrome) else {}))
            page = browser.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True)
            problems = []
            page.on("pageerror", lambda e: problems.append(str(e)))
            page.on("console", lambda m: problems.append(m.text) if m.type == "error" else None)
            page.goto(base)
            page.wait_for_selector(".live-stage[data-ready=true]")
            bubble, canvas = page.locator(".live-bubble"), page.locator("canvas")
            mouth_moves = "() => +document.querySelector('canvas').dataset.mouth > .15"
            if lines:
                # Greets in writing, with the mouth shut.
                page.wait_for_selector(".live-bubble.shown")
                greets = [x["text"].replace("{name}", lines["name"]["default_display"]) for x in lines["lines"] if x["part"] == "greet"]
                assert bubble.inner_text() in greets, bubble.inner_text()
            page.wait_for_timeout(500)
            assert float(canvas.get_attribute("data-mouth")) < .05
            page.screenshot(path=WORK / "phone.png")

            if lines:
                # The first touch says the greeting; there is no recording yet, so only the mouth moves.
                said = bubble.inner_text()
                page.mouse.click(195, 420)
                page.wait_for_function(mouth_moves)
                assert bubble.inner_text() == said
                page.wait_for_function("() => document.querySelector('.live-state').classList.contains('is-idle')", timeout=20000)
                # A place not touched before, now that recordings exist.
                urllib.request.urlopen(urllib.request.Request(base + "/voice", json.dumps(
                    [f"line-{Path(x['voice']).name}" for x in lines["lines"]]).encode()))
                reads = []
                page.on("request", lambda r: reads.append(r.post_data) if r.url.endswith("readVoice") else None)
                page.mouse.click(195, 330)
                page.wait_for_function(mouth_moves)
                assert canvas.get_attribute("data-line") and any("line-" in r for r in reads), reads
                # The recording lasts 1.5 seconds, less than reading the line would take.
                page.screenshot(path=WORK / "touch.png")

            # A message interrupts her, and is answered sentence by sentence.
            page.locator(".composer input").fill("会議が三つも続いてさ")
            page.keyboard.press("Enter")
            page.wait_for_selector(".live-state.is-waiting")
            page.mouse.click(195, 420)  # a touch while she thinks does not cancel the answer
            page.wait_for_function("() => document.querySelector('.live-bubble').innerText.includes('三つ！？')", timeout=15000)
            page.wait_for_function(mouth_moves)
            page.screenshot(path=WORK / "reply.png")
            page.wait_for_function("() => document.querySelector('.live-bubble').innerText.includes('褒めてあげる')", timeout=15000)
            page.wait_for_selector(".live-state.is-idle", timeout=15000)
            prompt = json.load(urllib.request.urlopen(base + "/prompts"))[-1]
            assert "会議が三つも続いてさ" in prompt and "## 今の日時" in prompt and "speak-reply.py" in prompt and "わたくし" in prompt, prompt

            for name, label in (("log", "これまでの会話"), ("memory", "覚えていること"), ("settings", "設定")):
                page.get_by_role("button", name=label, exact=True).first.click()
                page.wait_for_selector(".panel")
                page.wait_for_timeout(300)
                page.screenshot(path=WORK / f"{name}.png")
                if name == "memory":
                    assert "会議が三つ" in page.locator(".panel").inner_text()
                page.keyboard.press("Escape")

            # The picture comes back after the phone has taken it away.
            page.evaluate("document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()")
            page.wait_for_function("() => { const s = document.querySelector('.live-stage'), g = s.querySelector('canvas').getContext('webgl2');"
                                   " return s.dataset.ready === 'true' && g && !g.isContextLost(); }")

            call(browser, base, problems)

            wide = browser.new_page(viewport={"width": 1280, "height": 760})
            wide.on("pageerror", lambda e: problems.append(str(e)))
            wide.goto(base)
            wide.wait_for_selector(".live-stage[data-ready=true]")
            wide.wait_for_timeout(700)
            wide.screenshot(path=WORK / "wide.png")
            widget = browser.new_page(viewport={"width": 340, "height": 160})
            widget.goto(base + "/#hatch_view=widget")
            widget.wait_for_function("() => document.body.innerText.includes('褒めてあげる')")
            widget.screenshot(path=WORK / "widget.png")
            browser.close()
            assert not problems, problems
    finally:
        server.terminate()
    print(f"OK {KEY}: {WORK}")


if __name__ == "__main__":
    main()
