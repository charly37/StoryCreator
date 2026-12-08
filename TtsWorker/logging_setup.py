"""Console logging for the TTS worker.

Every module logs through the `tts-worker` logger; this module owns the handler so the
output has one consistent, greppable shape:

    2026-12-05T13:59:35.123Z INFO     tts-worker Claimed request 6b13...

Design rules:

* one record per line — VictoriaLogs treats every newline as a separate record;
* UTC timestamps with milliseconds, matching the `_time` values the Node app emits;
* the level is padded so messages line up, and coloured only on an interactive
  terminal (`NO_COLOR` disables it, `TTS_LOG_COLOR=always|never` forces it);
* third-party SDKs (`pymongo`, `elevenlabs`, `httpx`, `urllib3`) are pinned to WARNING
  because they log every connection and command reply at DEBUG.

Called once from `TtsWorker.main()` after the CLI flags are parsed, so `--log-level`
actually takes effect.
"""

from __future__ import annotations

import logging
import os
import sys
from datetime import datetime, timezone

LOG_LEVEL_ALIASES = {
    "TRACE": "DEBUG",
    "DEBUG": "DEBUG",
    "INFO": "INFO",
    "WARN": "WARNING",
    "WARNING": "WARNING",
    "ERROR": "ERROR",
    "FATAL": "CRITICAL",
    "SILENT": "CRITICAL",
}

NOISY_LOGGERS = ("pymongo", "elevenlabs", "httpx", "urllib3")

_LEVEL_WIDTH = 8
_COLOURS = {
    "DEBUG": "\033[36m",  # cyan
    "INFO": "\033[32m",  # green
    "WARNING": "\033[33m",  # yellow
    "ERROR": "\033[31m",  # red
    "CRITICAL": "\033[1;31m",  # bold red
}
_RESET = "\033[0m"


def resolve_log_level(value: str | int | None = None) -> int:
    """Map `LOG_LEVEL` / `--log-level` spellings onto a `logging` level.

    Unknown values fall back to INFO, like the Node app's pino setup.
    """
    if isinstance(value, int):
        return value
    raw = (value or os.environ.get("LOG_LEVEL", "INFO")).strip().upper()
    return getattr(logging, LOG_LEVEL_ALIASES.get(raw, "INFO"))


def _use_colour() -> bool:
    mode = os.environ.get("TTS_LOG_COLOR", "").strip().lower()
    if mode in ("1", "true", "yes", "always", "on"):
        return True
    if mode in ("0", "false", "no", "never", "off") or os.environ.get("NO_COLOR"):
        return False
    return sys.stdout.isatty()


class ConsoleFormatter(logging.Formatter):
    """`<iso8601 utc> <LEVEL padded> <logger> <message>`, optional ANSI level colour."""

    def __init__(self, colour: bool = False) -> None:
        super().__init__()
        self._colour = colour

    def formatTime(self, record: logging.LogRecord, datefmt: str | None = None) -> str:
        stamp = datetime.fromtimestamp(record.created, tz=timezone.utc)
        return stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")

    def format(self, record: logging.LogRecord) -> str:
        level = record.levelname.ljust(_LEVEL_WIDTH)
        if self._colour:
            level = f"{_COLOURS.get(record.levelname, '')}{level}{_RESET}"

        line = f"{self.formatTime(record)} {level} {record.name} {record.getMessage()}"
        if record.exc_info:
            line = f"{line}\n{self.formatException(record.exc_info)}"
        return line


def configure_logging(level: str | int | None = None) -> int:
    """Install the console handler on the root logger and return the resolved level.

    Safe to call more than once: the previous worker handler is replaced instead of
    stacking (tests and restarts would otherwise duplicate every line).
    """
    resolved = resolve_log_level(level)

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(ConsoleFormatter(colour=_use_colour()))
    # Mark our handler so a second call can find and replace it.
    handler._tts_worker_handler = True  # type: ignore[attr-defined]

    root = logging.getLogger()
    for existing in list(root.handlers):
        if getattr(existing, "_tts_worker_handler", False):
            root.removeHandler(existing)
    root.addHandler(handler)
    root.setLevel(resolved)
    logging.getLogger("tts-worker").setLevel(resolved)

    # Keep the SDKs at WARNING regardless of LOG_LEVEL; debug output there is noise
    # (every heartbeat and command reply) and can dump whole documents.
    for name in NOISY_LOGGERS:
        logging.getLogger(name).setLevel(max(logging.WARNING, resolved))

    return resolved
