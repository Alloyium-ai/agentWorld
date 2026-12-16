"""Check held movement under simulated delay on an empty loopback Pinefall world."""
import argparse
import re
import shutil

from playwright.sync_api import expect, sync_playwright


# Delay each direction by 65 ms and vary the inbound delay by up to 30 ms.
# Observe signed world snapshots before delaying delivery to the client.
DELAY = """
(() => {
  const jitter = [0, 8, 30, 2, 16, 5, 0, 22, 12, 10];
  let index = 0, data;
  window.samples = [];
  window.WebSocket = class extends WebSocket {
    send(data) {
      setTimeout(() => { if (this.readyState === 1) super.send(data); }, 65);
    }
    set onmessage(receive) {
      super.onmessage = event => {
        const message = JSON.parse(event.data);
        if (message.type === 'frame' || message.type === 'delta') {
          data = message.type === 'frame' ? message.data : message.patch.map(op =>
            typeof op === 'string' ? op : data.slice(op[0], op[0] + op[1])).join('');
          const { tick, players } = JSON.parse(data).state;
          const player = players.find(p => p.name === 'ViewQA');
          if (player) samples.push({ tick, dz: player.dz, id: player.id });
        }
        setTimeout(() => receive(event), 65 + jitter[index++ % jitter.length]);
      };
    }
  };
})();
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=3108)
    args = parser.parse_args()
    if not 0 < args.port <= 65535:
        parser.error("Use a valid local port")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"))
        page = browser.new_page(viewport={"width": 1280, "height": 720})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(DELAY)
        page.goto(f"http://127.0.0.1:{args.port}/?name=ViewQA&renderer=cpu")
        expect(page.locator("#count")).to_have_text("1 online", timeout=25000)
        page.wait_for_timeout(1250)
        page.evaluate("window.samples = []")
        page.keyboard.down("Shift")
        page.keyboard.down("w")
        page.wait_for_timeout(4400)
        page.keyboard.up("w")
        page.keyboard.up("Shift")
        page.wait_for_timeout(700)
        samples = page.evaluate("window.samples")
        # Discard key-down latency and leave room for release on the main street.
        steady = samples[4:35]
        moved = sum(s["dz"] < 0 for s in steady)
        print(f"Movement on {moved}/{len(steady)} world ticks, final dz {samples[-1]['dz']}")
        if errors or len({s["id"] for s in samples}) != 1:
            raise RuntimeError(f"Browser error or player changed during run {errors}")
        if any(b["tick"] != a["tick"] + 1 for a, b in zip(samples, samples[1:])):
            raise RuntimeError("Missing observations during test")
        if moved < 29 or samples[-1]["dz"] != 0 or len(samples) < 44:
            raise RuntimeError("Interrupted movement or failed to stop after release")
        meter = page.locator("#performance")
        expect(meter).to_be_visible()
        expect(meter).to_have_text(re.compile(r"\d+ FPS · CPU"))
        page.keyboard.press("p")
        expect(meter).to_be_hidden()
        page.keyboard.press("p")
        expect(meter).to_be_visible()
        browser.close()


if __name__ == "__main__":
    main()
