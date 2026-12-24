import os
import unittest
from unittest.mock import patch

import service


class IntelligenceTests(unittest.TestCase):
    def test_indicator_validation(self):
        for value, expected in [
            ("192.0.2.7", "ip"), ("fixture.example.invalid", "domain"),
            ("https://example.invalid/fixture", "url"), ("file:///tmp/a", None),
            ("http://user:secret@example.invalid", None), ("999.0.0.1", None),
            ("x\n.invalid", None),
        ]:
            self.assertEqual(service.classify_indicator(value), expected)

    def test_missing_feed_keys_are_failures(self):
        with patch.dict(os.environ, {}, clear=True):
            for fetcher in (service.fetch_urlhaus, service.fetch_threatfox):
                with self.assertRaises(RuntimeError):
                    fetcher()

    def test_failed_feed_fetch_is_not_a_successful_empty_refresh(self):
        with patch.dict(os.environ, {"URLHAUS_AUTH_KEY": "synthetic"}):
            with patch.object(service, "read_feed", side_effect=TimeoutError("synthetic")):
                with self.assertRaises(RuntimeError):
                    service.fetch_urlhaus()


if __name__ == "__main__":
    unittest.main()
