"""Measure a local, isolated agentWorld instance with a browser and seven live agents."""
import argparse
import json
import statistics
import shutil
import subprocess
from playwright.sync_api import expect, sync_playwright

# Measure intervals between actual presentations into the game's Canvas2D buffer.
# On the WebGL path the game draws once per requestAnimationFrame callback.
INSTRUMENT = """
(() => {
  let start, last, intervals;
  function sample() {
    if (!intervals) return;
    const now = performance.now();
    intervals.push(now-last);
    last = now;
  }
  const proto = CanvasRenderingContext2D.prototype;
  const original = proto.putImageData;
  proto.putImageData = function(...args) {
    original.apply(this, args);
    if (this.canvas.id === 'scene') sample();
  };
  window.startSampling = () => {
    intervals = [];
    start = last = performance.now();
    if (document.querySelector('#scene').dataset.renderer === 'webgl') {
      requestAnimationFrame(function frame() {
        if (intervals) { sample(); requestAnimationFrame(frame); }
      });
    }
  };
  window.finishSampling = () => {
    const sorted = intervals.sort((a,b) => a-b);
    const seconds = (last-start)/1000;
    intervals = null;
    const canvas = document.querySelector('#scene');
    return { renderer: canvas.dataset.renderer, width: canvas.width, height: canvas.height,
      seconds, frames: sorted.length, fps: sorted.length/seconds,
      p95ms: sorted[Math.floor(sorted.length*.95)] };
  };
})();
"""


def phase(page, name, seconds):
    keys = page.keyboard
    if name == "turn":
        keys.down("ArrowRight")
    if name == "run":
        keys.down("Shift")
        keys.down("w")
    page.wait_for_timeout(250)
    page.evaluate("startSampling()")
    if name == "run":
        # Stay on the unobstructed main street. Reverse every two seconds.
        direction = "w"
        for i in range(0, seconds, 2):
            page.wait_for_timeout(min(2, seconds - i) * 1000)
            keys.up(direction)
            if i + 2 < seconds:
                direction = "s" if direction == "w" else "w"
                keys.down(direction)
        keys.up("Shift")
    else:
        page.wait_for_timeout(seconds * 1000)
    results = page.evaluate("finishSampling()")
    if name == "turn":
        keys.up("ArrowRight")
    if not results.get("frames") or not page.locator("#connection").is_hidden():
        raise RuntimeError("Rendering stopped or player disconnected")
    print(name, json.dumps(results), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=3108)
    parser.add_argument("--seconds", type=int, default=20, help="Seconds per phase")
    parser.add_argument("--uncapped", action="store_true", help="Measure draw throughput without vsync")
    parser.add_argument("--renderer", choices=["auto", "webgl", "cpu"], default="auto")
    args = parser.parse_args()
    if args.seconds < 4 or not 0 < args.port <= 65535:
        parser.error("Use a valid local port and at least four seconds per phase")
    origin = f"http://127.0.0.1:{args.port}"
    flags = ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"]
    if args.uncapped:
        flags.extend(["--disable-frame-rate-limit", "--disable-gpu-vsync"])
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"), args=flags)
        print("Chromium", browser.version, "uncapped" if args.uncapped else "default", flush=True)
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        sizes = []
        snapshot_sizes = []
        counts = {"frame": 0, "delta": 0}
        data = ""

        def receive(payload):
            nonlocal data
            packet = json.loads(payload)
            counts[packet["type"]] += 1
            if packet["type"] == "frame":
                data = packet["data"]
            else:
                data = "".join(op if isinstance(op, str) else data[op[0]:op[0]+op[1]] for op in packet["patch"])
            full = {"type": "frame", "data": data, "signatures": packet["signatures"]}
            sizes.append(len(payload.encode()))
            snapshot_sizes.append(len(json.dumps(full, separators=(",", ":")).encode()))

        page.on("websocket", lambda socket: socket.on("framereceived", receive))
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(INSTRUMENT)
        page.goto(origin + "/?name=Bench&renderer=" + args.renderer)
        page.locator("#connection").wait_for(state="hidden", timeout=15000)
        # A closed browser's signed session can take 150 ticks to expire.
        expect(page.locator("#count")).to_have_text("1 online", timeout=25000)
        process = subprocess.Popen(["node", "scripts/load.ts", origin, str(3 * args.seconds + 6)])
        try:
            expect(page.locator("#count")).to_have_text("8 online", timeout=15000)
            page.wait_for_timeout(10000)
            sizes.clear()
            snapshot_sizes.clear()
            for name in ("still", "run", "turn"):
                phase(page, name, args.seconds)
            if sizes:
                print("Stream", counts, "wire / equivalent full bytes", sum(sizes), sum(snapshot_sizes),
                      "median full bytes", statistics.median(snapshot_sizes))
                tools = page.context.new_cdp_session(page)
                tools.send("HeapProfiler.collectGarbage")
                memory = tools.send("Runtime.getHeapUsage")
                print("Median WS message bytes", statistics.median(sizes),
                      "JS heap bytes", memory["usedSize"], "backing storage bytes", memory.get("backingStorageSize"))
            if process.wait(timeout=15) or errors:
                raise RuntimeError(f"Load test failed, browser errors {errors}")
        finally:
            browser.close()
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=10)


if __name__ == "__main__":
    main()
