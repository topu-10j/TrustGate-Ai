"""Regression checks for the read-only release controls."""
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[2]


class GateTests(unittest.TestCase):
    def test_security_model_image_paths_match_docker_layout(self):
        build_image = (ROOT / "scripts/ci/build_image.py").read_text()
        dockerfile = (ROOT / "security-engine/Dockerfile").read_text()
        self.assertIn("/app/dlp/models/", build_image)
        self.assertIn("/app/member01_model/artifacts_v4/", build_image)
        self.assertIn("dlp/models/dlp_model.joblib", dockerfile)
        self.assertIn("member01_model/artifacts_v4/model.json", dockerfile)

    def test_preflight_rejects_missing_operator_pins(self):
        env = {key: value for key, value in os.environ.items()
               if key not in {"DLP_MODEL_SHA256", "DOC_MODEL_SHA256"}}
        result = subprocess.run([sys.executable, "scripts/ci/preflight.py", "trustgate-ci-guard"],
                                cwd=ROOT, env=env, capture_output=True)
        self.assertEqual(result.returncode, 1)
        self.assertNotIn(b"Traceback", result.stderr)

    def test_release_gate_checks_all_required_acceptance_areas(self):
        data = json.loads((ROOT / "deploy/release-gates.json").read_text())
        self.assertEqual(set(data), {"grounded_rag", "general_chat_provider", "security_detection",
                                    "external_integrations", "production_tls_rotation", "backup_restore"})
        result = subprocess.run([sys.executable, "scripts/ci/release_gate.py"], cwd=ROOT, capture_output=True)
        blocked = any(item.get("status") != "PASS" or not item.get("reviewer") or not item.get("evidence")
                      for item in data.values())
        self.assertEqual(result.returncode, int(blocked))


if __name__ == "__main__":
    unittest.main()
