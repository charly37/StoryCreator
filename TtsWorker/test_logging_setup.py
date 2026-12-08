"""Tests for the worker's console log formatting.

Pure stdlib, so they run anywhere:

    cd TtsWorker && python -m unittest test_logging_setup -v
"""

import logging
import os
import sys
import unittest
from unittest.mock import patch

from logging_setup import ConsoleFormatter, configure_logging, resolve_log_level


def make_record(level: int = logging.INFO, message: str = "hello") -> logging.LogRecord:
    record = logging.LogRecord("tts-worker", level, __file__, 1, message, (), None)
    record.created = 1765000775.123
    return record


class ResolveLogLevelTests(unittest.TestCase):
    def test_aliases_match_the_worker_conventions(self):
        self.assertEqual(resolve_log_level("DEBUG"), logging.DEBUG)
        self.assertEqual(resolve_log_level("warn"), logging.WARNING)
        self.assertEqual(resolve_log_level("fatal"), logging.CRITICAL)
        self.assertEqual(resolve_log_level("silent"), logging.CRITICAL)

    def test_unknown_values_fall_back_to_info(self):
        with patch.dict(os.environ, {"LOG_LEVEL": ""}, clear=False):
            self.assertEqual(resolve_log_level("nope"), logging.INFO)
            self.assertEqual(resolve_log_level(None), logging.INFO)

    def test_integers_pass_through(self):
        self.assertEqual(resolve_log_level(logging.ERROR), logging.ERROR)


class ConsoleFormatterTests(unittest.TestCase):
    def test_line_shape(self):
        line = ConsoleFormatter().format(make_record())

        self.assertRegex(
            line,
            r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z INFO     tts-worker hello$",
        )
        self.assertNotIn("\n", line)

    def test_levels_are_padded_for_alignment(self):
        self.assertIn(" INFO     tts-worker ", ConsoleFormatter().format(make_record()))
        self.assertIn(
            " WARNING  tts-worker ",
            ConsoleFormatter().format(make_record(logging.WARNING)),
        )

    def test_colour_is_optional(self):
        self.assertNotIn("\033[", ConsoleFormatter(colour=False).format(make_record()))
        self.assertIn("\033[32m", ConsoleFormatter(colour=True).format(make_record()))

    def test_exception_text_is_appended(self):
        try:
            raise ValueError("boom")
        except ValueError:
            record = logging.LogRecord(
                "tts-worker", logging.ERROR, __file__, 1, "failed", (), sys.exc_info()
            )

        line = ConsoleFormatter().format(record)

        self.assertIn("failed", line)
        self.assertIn("ValueError: boom", line)


class ConfigureLoggingTests(unittest.TestCase):
    def setUp(self):
        root = logging.getLogger()
        self._handlers = list(root.handlers)
        self._level = root.level
        self._worker_level = logging.getLogger("tts-worker").level
        self._sdk_levels = {
            name: logging.getLogger(name).level
            for name in ("pymongo", "elevenlabs", "httpx", "urllib3")
        }

    def tearDown(self):
        root = logging.getLogger()
        for handler in list(root.handlers):
            if getattr(handler, "_tts_worker_handler", False):
                root.removeHandler(handler)
        for handler in self._handlers:
            if handler not in root.handlers:
                root.addHandler(handler)
        root.setLevel(self._level)
        logging.getLogger("tts-worker").setLevel(self._worker_level)
        for name, level in self._sdk_levels.items():
            logging.getLogger(name).setLevel(level)

    def test_calling_twice_replaces_the_handler(self):
        configure_logging("info")
        configure_logging("debug")

        ours = [
            handler
            for handler in logging.getLogger().handlers
            if getattr(handler, "_tts_worker_handler", False)
        ]

        self.assertEqual(len(ours), 1)
        self.assertEqual(logging.getLogger("tts-worker").level, logging.DEBUG)

    def test_noisy_sdks_stay_at_warning(self):
        configure_logging("debug")

        for name in ("pymongo", "elevenlabs", "httpx", "urllib3"):
            self.assertGreaterEqual(logging.getLogger(name).level, logging.WARNING)


if __name__ == "__main__":
    unittest.main()
