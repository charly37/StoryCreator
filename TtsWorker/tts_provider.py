"""
Text-to-speech providers for the StoryCreator worker.

Two implementations:

* `ElevenLabsProvider` — the provider already proven in PortugueseLearning
  (`eleven_flash_v2_5`, `mp3_44100_128`).
* `FakeProvider` — emits silence sized from the input text, so the whole
  clip -> render -> serve pipeline can be exercised without spending credits.
  Select it with `TTS_PROVIDER=fake`.

Failures are raised as `TtsError` subclasses carrying a stable `code` (translated by the
UI), a `retryable` flag the worker acts on, and a header-free `detail` string that is
persisted for investigations. Quota exhaustion is not retryable: only topping up the
account can fix it, so the request is failed and the author re-submits.
"""

from __future__ import annotations

import io
import json
import logging
import os
from typing import Any

log = logging.getLogger("tts-worker")

DEFAULT_MODEL_ID = "eleven_flash_v2_5"
DEFAULT_OUTPUT_FORMAT = "mp3_44100_128"
# Slower than natural pace, matching PortugueseLearning's narration (speed=0.75):
# learners parse the story better at reduced speed.
DEFAULT_SPEED = 0.75


class TtsError(RuntimeError):
    """A synthesis failure carrying a code the UI can translate and the worker can act on.

    `code` is stable and machine-readable (e.g. `quota_exceeded`); the UI maps it to a
    translated hint. `detail` keeps the sanitised provider diagnostics for operators and
    is only ever written to MongoDB, never returned by the API.
    """

    code = "tts_error"
    retryable = False

    def __init__(
        self,
        message: str,
        *,
        code: str | None = None,
        detail: str = "",
        retryable: bool | None = None,
    ) -> None:
        super().__init__(message)
        if code is not None:
            self.code = code
        if retryable is not None:
            self.retryable = retryable
        self.detail = detail or str(message)
        # Filled in by the caller as the failure travels up (sentence, phase, progress).
        self.context: dict[str, Any] = {}


class QuotaExceededError(TtsError):
    """The account is out of credits. Retrying cannot help — the author must top up."""

    code = "quota_exceeded"
    retryable = False


class AuthenticationError(TtsError):
    """The API key was rejected (revoked, wrong key, missing permission)."""

    code = "invalid_api_key"
    retryable = False


class RateLimitError(TtsError):
    """The provider asked us to slow down; retrying later is expected to work."""

    code = "rate_limited"
    retryable = True


class TransientProviderError(TtsError):
    """Network error, timeout or 5xx — retrying later is expected to work."""

    code = "provider_unavailable"
    retryable = True


class InvalidRequestError(TtsError):
    """The provider rejected the payload (unknown voice, bad text, invalid model)."""

    code = "invalid_request"
    retryable = False


def _collapse(text: Any, limit: int = 600) -> str:
    """One line, so a record stays one line in VictoriaLogs."""
    return " ".join(str(text).split())[:limit]


def _error_parts(exc: BaseException) -> tuple[int | None, dict, str]:
    """Pull `status_code`, the parsed body and the provider's error code off an SDK error."""
    status = getattr(exc, "status_code", None)
    if not isinstance(status, int):
        status = None

    body = getattr(exc, "body", None)
    if isinstance(body, (str, bytes)):
        try:
            body = json.loads(body)
        except (TypeError, ValueError):
            body = {"message": str(body)[:600]}
    if not isinstance(body, dict):
        body = {}

    detail = body.get("detail")
    if isinstance(detail, dict):
        code = str(detail.get("code") or "")
    elif isinstance(detail, str):
        code = detail
    else:
        code = str(body.get("code") or "")
    return status, body, code


def _provider_detail(status: int | None, body: dict, fallback: str) -> str:
    """Compact, header-free diagnostics (the SDK's `str()` includes every HTTP header)."""
    detail = body.get("detail") if isinstance(body.get("detail"), dict) else {}
    code = detail.get("code") or body.get("code") or ""
    message = detail.get("message") or body.get("message") or ""
    request_id = detail.get("request_id") or body.get("request_id") or ""

    parts: list[str] = []
    if status is not None:
        parts.append(f"status={status}")
    if code:
        parts.append(f"code={_collapse(code, 80)}")
    if message:
        parts.append(f"message={_collapse(message)}")
    if request_id:
        parts.append(f"request_id={_collapse(request_id, 80)}")
    return " | ".join(parts) or _collapse(fallback)


def classify_provider_error(exc: BaseException) -> TtsError:
    """Map an ElevenLabs SDK exception onto the worker's error taxonomy.

    Quota exhaustion is reported by ElevenLabs as HTTP 401 with
    `detail.code == 'quota_exceeded'`, so it must be distinguished from a bad key.
    """
    status, body, provider_code = _error_parts(exc)
    haystack = f"{provider_code} {body} {exc}".lower()
    detail = _provider_detail(status, body, str(exc))

    if "quota_exceeded" in haystack or "quota_exceeded" in provider_code.lower():
        return QuotaExceededError("ElevenLabs quota exceeded", detail=detail)
    if status in (401, 403):
        return AuthenticationError("ElevenLabs rejected the API key", detail=detail)
    if status == 429:
        return RateLimitError("ElevenLabs rate limit reached", detail=detail)
    if status is not None and status >= 500:
        return TransientProviderError("ElevenLabs is unavailable", detail=detail)
    if status in (400, 404, 409, 422):
        return InvalidRequestError("ElevenLabs rejected the request", detail=detail)
    # No HTTP status: a timeout, connection reset or other SDK/transport failure.
    return TransientProviderError("ElevenLabs call failed", detail=detail)


class ElevenLabsProvider:
    """Thin wrapper over `elevenlabs.client.ElevenLabs`."""

    def __init__(
        self,
        api_key: str,
        model_id: str = DEFAULT_MODEL_ID,
        output_format: str = DEFAULT_OUTPUT_FORMAT,
        speed: float = DEFAULT_SPEED,
    ) -> None:
        # Imported lazily so the fake provider works without the SDK installed.
        from elevenlabs.client import ElevenLabs

        self._client = ElevenLabs(api_key=api_key)
        self._model_id = model_id
        self._output_format = output_format
        self._speed = speed

    def synthesize(self, text: str, language_code: str, voice_id: str) -> bytes:
        from elevenlabs import VoiceSettings

        try:
            stream = self._client.text_to_speech.convert(
                text=text,
                voice_id=voice_id,
                language_code=language_code or None,
                model_id=self._model_id,
                output_format=self._output_format,
                voice_settings=VoiceSettings(speed=self._speed),
            )
            return b"".join(stream)
        except Exception as exc:  # noqa: BLE001 - SDK raises many shapes
            raise classify_provider_error(exc) from exc


class FakeProvider:
    """Writes silence instead of speech. No network, no credits.

    `TTS_FAKE_ERROR` injects a provider failure so the queue's error handling and the
    UI's failure reporting can be exercised without spending credits:
    `quota` (not retried), `invalid` (bad key/voice) or `transient` (retried, then fails).
    """

    def __init__(self, ms_per_char: int = 50, min_ms: int = 300, fail_mode: str = "") -> None:
        self._ms_per_char = ms_per_char
        self._min_ms = min_ms
        self._fail_mode = (fail_mode or "").strip().lower()

    def synthesize(self, text: str, language_code: str, voice_id: str) -> bytes:
        if self._fail_mode == "quota":
            raise QuotaExceededError(
                "Fake quota exhaustion",
                detail="status=401 | code=quota_exceeded | message=This request exceeds your quota (fake)",
            )
        if self._fail_mode == "invalid":
            raise InvalidRequestError(
                "Fake invalid request",
                detail="status=400 | code=invalid_request | message=voice not found (fake)",
            )
        if self._fail_mode == "transient":
            raise TransientProviderError(
                "Fake transient failure",
                detail="status=503 | code=service_unavailable | message=try again later (fake)",
            )

        from pydub import AudioSegment

        duration = max(self._min_ms, len(text) * self._ms_per_char)
        buffer = io.BytesIO()
        AudioSegment.silent(duration=duration, frame_rate=44100).export(buffer, format="mp3")
        return buffer.getvalue()


def build_provider(dry_run: bool = False):
    """Resolve the provider from the environment (`TTS_PROVIDER`)."""
    name = os.environ.get("TTS_PROVIDER", "elevenlabs").strip().lower()
    if dry_run or name == "fake":
        fail_mode = os.environ.get("TTS_FAKE_ERROR", "")
        if fail_mode:
            log.warning("Fake TTS provider will fail every call with TTS_FAKE_ERROR=%s", fail_mode)
        else:
            log.info("Using fake TTS provider (silence; no credits consumed)")
        return FakeProvider(fail_mode=fail_mode)

    api_key = os.environ.get("TEXT_TO_SPEECH_API_KEY", "").strip()
    if not api_key:
        raise TtsError("TEXT_TO_SPEECH_API_KEY is not set", code="missing_api_key")

    speed = float(os.environ.get("TTS_SPEED", DEFAULT_SPEED))
    log.info(
        "Using ElevenLabs provider (model=%s, format=%s, speed=%s)",
        DEFAULT_MODEL_ID,
        DEFAULT_OUTPUT_FORMAT,
        speed,
    )
    return ElevenLabsProvider(api_key=api_key, speed=speed)
