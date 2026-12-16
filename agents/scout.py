"""Independent agentWorld player. Run with --help for connection options."""

import argparse
import base64
import hashlib
import json
import math
import os
import re
import time
from collections import deque
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from websockets.exceptions import WebSocketException
from websockets.sync.client import connect


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def load_world(origin, pin):
    uri = urlsplit(origin)
    local = uri.hostname in ("127.0.0.1", "::1", "localhost")
    if (not uri.hostname or uri.username is not None or uri.query or uri.fragment
            or uri.path not in ("", "/")):
        raise ValueError("Supply a world origin without a path, credentials or query")
    if uri.scheme != "https" and not (local and uri.scheme == "http"):
        raise ValueError("Only HTTPS and local HTTP are supported")
    if not local and not pin:
        raise ValueError("A trusted --pin is required for remote worlds")

    with build_opener(NoRedirect).open(origin.rstrip("/") + "/api/world", timeout=8) as response:
        raw = response.read(65537)
    if len(raw) > 65536:
        raise ValueError("World descriptor too large")
    manifest = hashlib.sha256(raw).hexdigest()
    if pin is not None and pin != manifest:
        raise ValueError("Descriptor pin mismatch")
    descriptor = json.loads(raw)
    layout = descriptor["terrain"].get("layout")
    islands = descriptor.get("world") == "tidelands"
    if islands != ("layout" in descriptor["terrain"]):
        raise ValueError("Inconsistent world layout")
    if islands and (not layout or layout["version"] != 1 or len(layout["islands"]) != 4
                    or len(layout["bridges"]) != 4 or layout["seed"] != 7319
                    or any(i["half"] != 56000 or not 3 <= len(i["outline"]) <= 64 for i in layout["islands"])):
        raise ValueError("Unknown island layout")
    if (descriptor["version"] not in ("1.1", "1.2") or descriptor["profile"] != "lockstep"
            or descriptor["tickHz"] != 10 or descriptor["terrain"]["radius"] != (192000 if islands else 50000)
            or len(descriptor["terrain"]["obstacles"]) > 512):
        raise ValueError("Unsupported world or trust profile")
    ws = "wss" if uri.scheme == "https" else "ws"
    return f"{ws}://{uri.netloc}/play?stream=delta1", manifest, descriptor


def encode(data):
    return base64.b64encode(data).decode("ascii")


def file_profile(path, manifest):
    try:
        with open(path, encoding="utf-8") as source:
            record = json.load(source)
    except FileNotFoundError:
        profile = Ed25519PrivateKey.generate()
        key = profile.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
                                    serialization.NoEncryption())
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as target:
            json.dump({"manifest": manifest, "key": encode(key)}, target)
        return profile
    if record["manifest"] != manifest:
        raise ValueError("Profile belongs to another world")
    key = serialization.load_der_private_key(base64.b64decode(record["key"], validate=True), None)
    if not isinstance(key, Ed25519PrivateKey):
        raise ValueError("Expected Ed25519 profile")
    return key


def expand_delta(previous, patch):
    if not isinstance(patch, list) or len(patch) > 26214:
        raise ValueError("Invalid delta")
    chunks, size = [], 0
    for op in patch:
        if isinstance(op, str):
            chunk = op.encode()
        elif (isinstance(op, list) and len(op) == 2 and all(type(v) is int for v in op)
              and op[0] >= 0 and op[1] > 0 and op[0] + op[1] <= len(previous)):
            chunk = previous[op[0]:op[0]+op[1]]
        else:
            raise ValueError("Invalid delta range")
        size += len(chunk)
        if size > 131072:
            raise ValueError("Oversized delta")
        chunks.append(chunk)
    return b"".join(chunks)


class Session:
    """Bind a fresh player key to one world and verify signed snapshots."""

    def __init__(self, manifest, validators, profile=None):
        self.profile = profile
        keys = [base64.b64decode(key, validate=True) for key in validators]
        if len(keys) != 4 or len(set(keys)) != 4 or list(map(encode, keys)) != validators:
            raise ValueError("Expected four distinct validators")
        self.validators = [Ed25519PublicKey.from_public_bytes(key) for key in keys]
        self.manifest = manifest
        self.key = Ed25519PrivateKey.generate()
        self.id = encode(self.key.public_key().public_bytes_raw())
        self.tick = -1
        self.previous = b''

    def read(self, raw):
        frame = json.loads(raw)
        if frame["type"] == "error":
            raise ValueError(f"World refused request: {frame['code']!r}")
        if frame["type"] == "delta":
            if (not self.previous or type(frame["base"]) is not int or frame["base"] != self.tick
                    or type(frame["tick"]) is not int or frame["tick"] <= self.tick):
                raise ValueError("Missing delta base. Reconnect for a fresh snapshot.")
            message = expand_delta(self.previous, frame["patch"])
        elif frame["type"] == "frame":
            message = frame["data"].encode("utf-8")
        else:
            raise ValueError("Unknown frame type")
        if len(message) > 131072 or len(frame["signatures"]) > 4:
            raise ValueError("Invalid frame size")
        signed = set()
        for vote in frame["signatures"]:
            index = vote["index"]
            if type(index) is not int or not 0 <= index < 4 or index in signed:
                continue
            try:
                signature = base64.b64decode(vote["signature"], validate=True)
                self.validators[index].verify(signature, message)
            except (InvalidSignature, ValueError):
                continue
            signed.add(index)
        if len(signed) < 3:
            raise ValueError("Fewer than three valid signatures")

        snapshot = json.loads(message)
        if snapshot["manifest"] != self.manifest:
            raise ValueError("Frame is for a different world")
        if self.profile and not re.fullmatch("[a-f0-9]{64}", snapshot.get("saveDigest", "")):
            raise ValueError("Missing checkpoint digest")
        tick = snapshot["state"]["tick"]
        if type(tick) is not int or not 0 <= tick < 2**53:
            raise ValueError("Invalid tick")
        if frame["type"] == "delta" and tick != frame["tick"]:
            raise ValueError("Wrong delta tick")
        if tick <= self.tick:
            return None
        self.previous = message
        self.tick = tick
        return snapshot

    def sign(self, **action):
        if self.profile and action["type"] == "join":
            data = json.dumps(["agentWorld/profile/1", self.manifest, self.id, self.tick],
                              separators=(",", ":")).encode()
            action["profile"] = {"id": encode(self.profile.public_key().public_bytes_raw()),
                                 "signature": encode(self.profile.sign(data))}
        payload = {"manifest": self.manifest, "tick": self.tick, "input": {"id": self.id, **action}}
        data = json.dumps(payload, separators=(",", ":"))
        return json.dumps({"data": data, "signature": encode(self.key.sign(data.encode()))})


def point(obj):
    return obj["x"], obj["z"]


class Scout:
    """Walk a one-metre grid to reachable loot. Replan if another player gets there first."""

    def __init__(self, terrain, destination=None):
        layout = terrain.get("layout") or {}
        islands = layout.get("islands", [])
        self.shelters = {i["id"]: point(i["shelter"]) for i in islands}
        self.destination = self.shelters[destination] if destination else None
        self.reach = terrain["reach"]
        self.shelter = point(terrain["shelter"])
        radius = terrain["radius"]
        coords = range(-radius, radius + 1, 1000)

        def land(x, z):
            for i in islands:
                dx, dz = abs(x - i["x"]), abs(z - i["z"])
                if max(dx, dz) > i["half"]:
                    continue
                if max(dx, dz) <= 36000:
                    return True
                inside = False
                ax, az = point(i["outline"][-1])
                for b in i["outline"]:
                    bx, bz = point(b)
                    cross = (x - ax) * (bz - az) - (z - az) * (bx - ax)
                    if not cross and (x-ax)*(x-bx) <= 0 and (z-az)*(z-bz) <= 0:
                        return True
                    if (az > z) != (bz > z) and (cross < 0) == (bz > az):
                        inside = not inside
                    ax, az = bx, bz
                if inside:
                    return True
            return any(2 * abs(x - b["x"]) <= b["width"] and 2 * abs(z - b["z"]) <= b["depth"]
                       for b in layout["bridges"])

        cells = {(x, z) for x in coords for z in coords if not islands or land(x, z)}
        # A rounded movement can overshoot a grid waypoint by a few mm.
        # Keep one free cell along each rail and away from the waterline.
        self.walkable = ({(x, z) for x, z in cells if
                          (x-1000, z) in cells and (x+1000, z) in cells and
                          (x, z-1000) in cells and (x, z+1000) in cells} if islands else cells)
        for bridge in layout.get("bridges", []):
            # Trim the landing rows as well. A client resuming on the last
            # millimetres of land must approach the deck from inside the rails.
            w, d = bridge["width"], bridge["depth"]
            x, z = point(bridge)
            self.walkable.difference_update((x + dx*w//2, z + dz*d//2)
                                            for dx in (-1, 1) for dz in (-1, 1))
        for box in terrain["obstacles"]:
            xs = [x for x in coords if abs(x - box["x"]) <= box["width"] / 2 + 500]
            zs = [z for z in coords if abs(z - box["z"]) <= box["depth"] / 2 + 500]
            self.walkable.difference_update((x, z) for x in xs for z in zs)
        self.goal = None
        self.route = []
        self.deaths = 0

    def path(self, start, goal):
        origin = tuple(round(v / 1000) * 1000 for v in start)
        queue = deque([origin])
        previous = {origin: None}
        while queue:
            cell = queue.popleft()
            if math.dist(cell, goal) <= self.reach - 100:
                route = []
                while cell is not None:
                    route.append(cell)
                    cell = previous[cell]
                if len(route) > 1 and route[-1] not in self.walkable:
                    route.pop()
                return route
            x, z = cell
            for neighbor in ((x - 1000, z), (x + 1000, z), (x, z - 1000), (x, z + 1000)):
                if neighbor in self.walkable and neighbor not in previous:
                    previous[neighbor] = cell
                    queue.append(neighbor)
        return []

    def decide(self, state, me):
        if me.get("room"):
            return {"type": "visit", "destination": "street"} if me["grounded"] else None
        here = point(me)
        pack = me["pack"]
        if me["health"] <= 35:
            for item in ("medkit", "food", "water"):
                if pack[item]:
                    self.goal = None
                    return {"type": "use", "item": item}

        candidates = {loot["id"]: point(loot) for loot in state["loot"]
                      if not pack[loot["item"]] and loot["availableAt"] <= state["tick"]}
        if all(pack.values()):
            home = min(self.shelters.values(), key=lambda p: math.dist(here, p), default=self.shelter)
            candidates = {"shelter": home}
        if self.destination:
            if math.dist(here, self.destination) <= self.reach:
                self.destination = None
            else:
                candidates = {"arrival": self.destination}

        if self.goal not in candidates or me["deaths"] != self.deaths:
            self.deaths = me["deaths"]
            for goal in sorted(candidates, key=lambda key: math.dist(here, candidates[key])):
                self.route = self.path(here, candidates[goal])
                if self.route:
                    self.goal = goal
                    break
            else:
                return None

        if math.dist(here, candidates[self.goal]) <= self.reach:
            if self.goal == "shelter":
                return {"type": "deliver"}
            return {"type": "take", "target": self.goal}

        while self.route and math.dist(here, self.route[-1]) < 50:
            self.route.pop()
        target = self.route[-1] if self.route else candidates[self.goal]
        scale = 100 / max(550, math.dist(here, target))
        return {"type": "move", "dx": round((target[0] - here[0]) * scale),
                "dz": round((target[1] - here[1]) * scale)}


def offered(action, hints):
    """Directions in discovery are examples. Match the requested capability."""
    kind = action["type"]
    for hint in hints:
        if hint["type"] != kind:
            continue
        if kind == "move" and action.get("pace", "walk") == hint.get("pace", "walk"):
            return True
        if kind == "jump" and action["power"] == hint["power"]:
            return True
        if kind == "roll" or action == hint:
            return True
    return False


def play(socket, session, policy, args):
    join_tick, pending = None, None
    probe_tick = None
    baseline = None
    seq = 0
    last_send = 0
    deadline = time.monotonic() + 10
    while True:
        frame = session.read(socket.recv(timeout=max(0, deadline - time.monotonic())))
        if not frame:
            if time.monotonic() >= deadline:
                raise TimeoutError("No fresh frames")
            continue
        deadline = time.monotonic() + 10
        tick = session.tick
        if join_tick is None:
            socket.send(session.sign(type="join", name=args.name, kind="agent"))
            join_tick = last_send = tick
            continue

        state = frame["state"]
        me = next((p for p in state["players"] if p["id"] == session.id), None)
        if me is None:
            if tick - join_tick > 50:
                raise TimeoutError("No active player for this session")
            continue
        if baseline is None:
            baseline = me["runs"]
            if session.profile:
                print(tick, "joined with", me["pack"], "deliveries", baseline, flush=True)
        if pending:
            result = next((r for r in frame["results"]
                           if r["id"] == session.id and r["seq"] == seq), None)
            if result is None:
                if tick - last_send > 50:
                    raise TimeoutError("Action outcome unknown, abandoning session")
                continue
            if args.stale_probe and seq == 1 and result["status"] != "stale":
                raise ValueError("Expected rejection of stale action")
            if result["status"] != "applied" or pending["type"] != "move":
                print(tick, pending, result["status"], "deliveries", me["runs"], flush=True)
            pending = None

        if args.runs and me["runs"] >= baseline + args.runs:
            return
        hints = frame["allowed"][session.id]
        observed = tick
        if args.stale_probe and seq == 0:
            # Submit a fresh envelope referring to an expired observation (AG-3).
            if probe_tick is None:
                probe_tick = tick
            if tick - probe_tick <= 50:
                continue
            observed = probe_tick
            pending = {"type": "move", "dx": 0, "dz": 0}
        else:
            pending = policy.decide(state, me)
        if pending and not offered(pending, hints):
            pending = None
        if pending:
            seq += 1
            socket.send(session.sign(type="act", seq=seq, observedTick=observed, action=pending))
            last_send = tick
        elif tick - last_send >= 50:
            socket.send(session.sign(type="ping"))
            last_send = tick


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:3000", help="HTTP(S) world origin")
    parser.add_argument("--name", default="Scout")
    parser.add_argument("--pin", help="Expected SHA-256 of /api/world, required outside loopback")
    parser.add_argument("--island", help="Travel to this island before scavenging")
    parser.add_argument("--profile", help="Private profile file for saved worlds, created on first use")
    parser.add_argument("--runs", type=int, default=0, help="Stop after N more deliveries, 0 for continuous")
    parser.add_argument("--stale-probe", action="store_true",
                        help="Test stale action rejection before normal play")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,18}", args.name) or args.runs < 0:
        parser.error("Use a 1-18 character alphanumeric, _ or - name and nonnegative run count")

    endpoint, manifest, world = load_world(args.url, args.pin)
    if (world["version"] == "1.2") != bool(args.profile):
        parser.error("Use --profile FILE for saved worlds (1.2) only")
    profile = file_profile(args.profile, manifest) if args.profile else None
    session = Session(manifest, world["validators"], profile)
    if args.island and args.island not in [i["id"] for i in world["terrain"].get("layout", {}).get("islands", [])]:
        parser.error("Choose an island ID from the descriptor")
    policy = Scout(world["terrain"], args.island)
    print("Joining", endpoint, "manifest", manifest, flush=True)
    with connect(endpoint, compression=None, max_size=262144, max_queue=8) as socket:
        try:
            play(socket, session, policy, args)
        finally:
            if session.tick >= 0:
                try:
                    socket.send(session.sign(type="leave"))
                except WebSocketException:
                    pass


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except (ValueError, OSError, WebSocketException, KeyError, TypeError) as error:
        raise SystemExit(f"Scout stopped: {error}") from None
