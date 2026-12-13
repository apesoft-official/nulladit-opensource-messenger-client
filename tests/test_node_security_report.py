import importlib.util
import unittest
from pathlib import Path

path = Path(__file__).resolve().parents[1] / "ops" / "node-reports" / "publish.py"
spec = importlib.util.spec_from_file_location("publish", path)
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


class SecurityEvidence(unittest.TestCase):
    def test_profile_requires_all_four_advertised_algorithms_and_suite(self):
        profile = {
            "id": "nulladit-signal-hybrid-v3-kyber1024-spqr-mlkem768",
            "handshake_classical": "X25519",
            "handshake_post_quantum": "Kyber1024-round3-pre-FIPS-203",
            "continuous_classical": "X25519-Double-Ratchet",
            "continuous_post_quantum": "SPQR-v1-ML-KEM-768",
        }
        config = {"suite":"nulladit-ratchet-multidevice-v3", "crypto_profile":profile}
        self.assertEqual(publisher.confirmed_profile(config), profile["id"])
        for field in profile:
            changed = dict(profile)
            changed[field] = "unrecognized"
            self.assertIsNone(publisher.confirmed_profile(dict(config, crypto_profile=changed)))
        self.assertIsNone(publisher.confirmed_profile(dict(config, suite="unknown")))

    def test_registration_does_not_imply_encryption(self):
        health = {"service":"NULLADIT", "messaging_registration":"era-permanent-v1"}
        report = publisher.observe("ab"*32, health)
        self.assertEqual(report["registration"], "era-permanent-v1")
        self.assertNotIn("security_profile", report)


if __name__ == "__main__":
    unittest.main()
