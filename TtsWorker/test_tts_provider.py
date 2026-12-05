"""Tests for provider error classification and the fake provider's failure modes.

`tts_provider` has no third-party imports at module level (the SDK is imported lazily),
so these run without pymongo/pydub/ffmpeg:

    cd TtsWorker && python -m unittest test_tts_provider -v
"""

import importlib.util
import os
import unittest
from unittest.mock import patch

from tts_provider import (
    AuthenticationError,
    FakeProvider,
    InvalidRequestError,
    QuotaExceededError,
    RateLimitError,
    TtsError,
    TransientProviderError,
    build_provider,
    classify_provider_error,
)


class FakeApiError(Exception):
    """Stand-in for `elevenlabs.core.api_error.ApiError`."""

    def __init__(self, status_code, body):
        super().__init__(f"headers: {{'x-secret': 'abc'}}, status_code: {status_code}, body: {body}")
        self.status_code = status_code
        self.body = body


QUOTA_BODY = {
    "detail": {
        "type": "invalid_request",
        "code": "quota_exceeded",
        "message": (
            "This request exceeds your quota of 83203. You have 7 credits remaining, "
            "while 18 credits are required for this request."
        ),
        "status": "quota_exceeded",
        "request_id": "6480bc0647f3135e0f713cb9e5b4e0d6",
    }
}


class ClassifyProviderErrorTests(unittest.TestCase):
    def test_quota_exceeded_is_not_retryable(self):
        error = classify_provider_error(FakeApiError(401, QUOTA_BODY))

        self.assertIsInstance(error, QuotaExceededError)
        self.assertEqual(error.code, "quota_exceeded")
        self.assertFalse(error.retryable)
        self.assertIn("7 credits remaining", error.detail)
        self.assertIn("request_id=6480bc0647f3135e0f713cb9e5b4e0d6", error.detail)

    def test_detail_does_not_include_http_headers(self):
        error = classify_provider_error(FakeApiError(401, QUOTA_BODY))

        self.assertNotIn("headers", error.detail)
        self.assertNotIn("x-secret", error.detail)

    def test_other_401_is_an_auth_error(self):
        error = classify_provider_error(FakeApiError(401, {"detail": {"code": "invalid_api_key"}}))

        self.assertIsInstance(error, AuthenticationError)
        self.assertEqual(error.code, "invalid_api_key")
        self.assertFalse(error.retryable)

    def test_403_is_treated_as_auth(self):
        error = classify_provider_error(FakeApiError(403, {}))

        self.assertIsInstance(error, AuthenticationError)

    def test_429_is_retryable(self):
        error = classify_provider_error(FakeApiError(429, {"detail": {"message": "slow down"}}))

        self.assertIsInstance(error, RateLimitError)
        self.assertTrue(error.retryable)
        self.assertIn("slow down", error.detail)

    def test_5xx_is_retryable(self):
        error = classify_provider_error(FakeApiError(503, {}))

        self.assertIsInstance(error, TransientProviderError)
        self.assertTrue(error.retryable)

    def test_4xx_is_invalid_request(self):
        error = classify_provider_error(FakeApiError(400, {"detail": {"code": "voice_not_found"}}))

        self.assertIsInstance(error, InvalidRequestError)
        self.assertEqual(error.code, "invalid_request")
        self.assertFalse(error.retryable)

    def test_transport_error_without_status_is_retryable(self):
        error = classify_provider_error(TimeoutError("read timeout"))

        self.assertIsInstance(error, TransientProviderError)
        self.assertTrue(error.retryable)

    def test_string_body_is_parsed(self):
        error = classify_provider_error(FakeApiError(429, '{"detail": {"message": "quota?"}}'))

        # A plain string body still classifies from the status code.
        self.assertIsInstance(error, RateLimitError)


class FakeProviderTests(unittest.TestCase):
    def test_fake_quota_mode_raises_quota_error(self):
        with self.assertRaises(QuotaExceededError):
            FakeProvider(fail_mode="quota").synthesize("hello", "en", "voice")

    def test_fake_invalid_mode_raises_invalid_request(self):
        with self.assertRaises(InvalidRequestError):
            FakeProvider(fail_mode="invalid").synthesize("hello", "en", "voice")

    def test_fake_transient_mode_is_retryable(self):
        with self.assertRaises(TransientProviderError) as raised:
            FakeProvider(fail_mode="transient").synthesize("hello", "en", "voice")

        self.assertTrue(raised.exception.retryable)


class BuildProviderTests(unittest.TestCase):
    def test_missing_api_key_has_its_own_code(self):
        env = {"TTS_PROVIDER": "elevenlabs", "TEXT_TO_SPEECH_API_KEY": ""}
        with patch.dict(os.environ, env, clear=False):
            with self.assertRaises(TtsError) as raised:
                build_provider()

        self.assertEqual(raised.exception.code, "missing_api_key")

    def test_fake_provider_honours_fake_error_env(self):
        env = {"TTS_PROVIDER": "fake", "TTS_FAKE_ERROR": "quota"}
        with patch.dict(os.environ, env, clear=False):
            provider = build_provider()

        self.assertIsInstance(provider, FakeProvider)
        with self.assertRaises(QuotaExceededError):
            provider.synthesize("hello", "en", "voice")

    def test_fake_provider_defaults_to_silence(self):
        env = {"TTS_PROVIDER": "fake", "TTS_FAKE_ERROR": ""}
        with patch.dict(os.environ, env, clear=False):
            provider = build_provider()

        self.assertEqual(provider._fail_mode, "")
        if importlib.util.find_spec("pydub") is None:
            self.skipTest("pydub is not installed in this container")
        self.assertTrue(provider.synthesize("hello", "en", "voice"))


if __name__ == "__main__":
    unittest.main()
