"""Run from the repository root with python -B -m unittest discover -s agents."""

import base64
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from scout import Scout, Session, encode, file_profile, load_world, offered


class CrossingTests(unittest.TestCase):
    def test_rounded_waypoints_stay_clear_of_bridge_edges(self):
        islands = [{"id": str(z), "x": 0, "z": z, "half": 4000, "shelter": {"x": -4000, "z": z}}
                   for z in (-8000, 8000)]
        bridge = {"x": 0, "z": 0, "width": 6000, "depth": 8000}
        scout = Scout({"radius": 12000, "reach": 2600, "obstacles": [], "shelter": islands[0]["shelter"],
                       "layout": {"islands": islands, "bridges": [bridge]}})
        path = scout.path((-3002, 4449), (-4000, -8000))
        self.assertTrue(path)
        self.assertTrue(all(abs(x) <= 2000 for x, z in path if abs(z) <= 4000))


class SignedSessionTests(unittest.TestCase):
    def setUp(self):
        self.keys = [Ed25519PrivateKey.generate() for _ in range(4)]
        self.validators = [encode(k.public_key().public_bytes_raw()) for k in self.keys]
        self.session = Session("a" * 64, self.validators)

    def frame(self, indices=(0, 1, 2), tick=23, manifest="a" * 64):
        data = json.dumps({"manifest": manifest, "state": {"tick": tick}})
        votes = [
            {"index": i, "signature": encode(self.keys[i].sign(data.encode()))}
            for i in indices
        ]
        return json.dumps({"type": "frame", "data": data, "signatures": votes})

    def test_signed_intent_is_bound_to_key_world_and_observation_tick(self):
        self.session.read(self.frame())
        signed = json.loads(self.session.sign(type="ping"))
        key = Ed25519PublicKey.from_public_bytes(base64.b64decode(self.session.id))
        key.verify(base64.b64decode(signed["signature"]), signed["data"].encode())
        self.assertEqual(json.loads(signed["data"]), {
            "manifest": self.session.manifest, "tick": 23,
            "input": {"id": self.session.id, "type": "ping"}
        })

    def test_saved_profile_authenticates_fresh_sessions_for_one_world(self):
        with TemporaryDirectory() as root:
            path = Path(root) / "player.profile"
            manifest = self.session.manifest
            owner = file_profile(path, manifest)
            session = Session(manifest, self.validators, file_profile(path, manifest))
            session.tick = 12
            join = json.loads(session.sign(type="join", name="Ash", kind="agent"))
            proof = json.loads(join["data"])["input"]["profile"]
            self.assertEqual(proof["id"], encode(owner.public_key().public_bytes_raw()))
            self.assertNotEqual(proof["id"], session.id)
            message = json.dumps(["agentWorld/profile/1", manifest, session.id, session.tick],
                                 separators=(",", ":")).encode()
            owner.public_key().verify(base64.b64decode(proof["signature"]), message)
            with self.assertRaisesRegex(ValueError, "another world"):
                file_profile(path, "b" * 64)
            with self.assertRaisesRegex(ValueError, "digest"):
                session.read(self.frame())

    def test_ignore_repeated_or_older_tick(self):
        self.assertIsNotNone(self.session.read(self.frame((0, 2, 3))))
        self.assertIsNone(self.session.read(self.frame()))
        self.assertIsNone(self.session.read(self.frame(tick=17)))

    def test_signed_delta_needs_exact_base_and_valid_signature(self):
        previous = json.loads(self.frame())
        packet = json.loads(self.frame(tick=24))
        offset = previous["data"].index("23")
        delta = {"type": "delta", "base": 23, "tick": 24, "signatures": packet["signatures"],
                 "patch": [[0, offset], "24", [offset + 2, len(previous["data"]) - offset - 2]]}
        with self.assertRaisesRegex(ValueError, "base"):
            self.session.read(json.dumps(delta))
        self.session.read(json.dumps(previous))
        with self.assertRaisesRegex(ValueError, "range"):
            self.session.read(json.dumps({**delta, "patch": [[-1, 20]]}))
        with self.assertRaisesRegex(ValueError, "signatures"):
            self.session.read(json.dumps({**delta, "patch": delta["patch"] + [" "]}))
        self.assertEqual(self.session.read(json.dumps(delta))["state"]["tick"], 24)
        with self.assertRaisesRegex(ValueError, "base"):
            self.session.read(json.dumps(delta))

    def test_wrong_manifest_or_modified_payload(self):
        with self.assertRaisesRegex(ValueError, "different world"):
            self.session.read(self.frame(manifest="b" * 64))
        modified = json.loads(self.frame())
        modified["data"] = modified["data"].replace("23", "24")
        with self.assertRaisesRegex(ValueError, "signatures"):
            self.session.read(json.dumps(modified))
        self.assertEqual(self.session.tick, -1)

    def test_votes_are_distinct_and_sufficient(self):
        for votes in [(0, 1), (0, 1, 0), (-1, 0, 1)]:
            with self.subTest(votes=votes), self.assertRaisesRegex(ValueError, "signatures"):
                self.session.read(self.frame(votes))
        with self.assertRaisesRegex(ValueError, "validators"):
            Session("a" * 64, self.validators[:3] + [self.validators[0]])

    def test_direction_is_free_but_the_move_must_be_available(self):
        hints = [{"type": "move", "pace": "walk", "dx": 0, "dz": -100},
                 {"type": "jump", "power": "normal", "dx": 0, "dz": 0},
                 {"type": "roll", "dx": 100, "dz": 0}]
        self.assertTrue(offered({"type": "move", "dx": 100, "dz": 0}, hints))
        self.assertTrue(offered({"type": "jump", "power": "normal", "dx": 35, "dz": 1}, hints))
        self.assertTrue(offered({"type": "roll", "dx": -99, "dz": 0}, hints))
        self.assertFalse(offered(dict(hints[0], pace="sprint"), hints))
        self.assertFalse(offered(dict(hints[1], power="extreme"), hints))
        self.assertFalse(offered(hints[2], []))

    def test_remote_world_must_be_pinned_and_encrypted(self):
        with self.assertRaisesRegex(ValueError, "trusted"):
            load_world("https://pinefall.example", None)
        with self.assertRaisesRegex(ValueError, "HTTPS"):
            load_world("http://pinefall.example", self.session.manifest)


if __name__ == "__main__":
    unittest.main()
