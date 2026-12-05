"""Queue-state tests for TtsWorker (retry policy and failure recording).

Importing `TtsWorker` pulls in pymongo and the audio stack, so these tests skip when the
worker's dependencies are not installed (they run in the `storycreator-scripts` image):

    cd TtsWorker && python -m unittest test_tts_worker -v
"""

import argparse
import unittest
from datetime import datetime, timedelta, timezone

try:  # The worker imports pymongo + pydub at module level.
    import TtsWorker as worker
    from tts_provider import TtsError, TransientProviderError
except Exception:  # pragma: no cover - depends on the environment
    worker = None


class FakeRequests:
    def __init__(self):
        self.claims = []
        self.updates = []

    def find_one_and_update(self, query, update, **kwargs):
        self.claims.append((query, update, kwargs))
        return None

    def update_one(self, query, update):
        self.updates.append((query, update))


class FakeContext:
    def __init__(self, max_attempts=3):
        self.requests = FakeRequests()
        self.args = argparse.Namespace(max_attempts=max_attempts)


@unittest.skipIf(worker is None, "worker dependencies are not installed")
class RetryDelayTests(unittest.TestCase):
    def test_backoff_doubles_per_attempt(self):
        self.assertEqual(worker.retry_delay(1, 30), 30)
        self.assertEqual(worker.retry_delay(2, 30), 60)
        self.assertEqual(worker.retry_delay(3, 30), 120)

    def test_backoff_is_capped(self):
        self.assertEqual(worker.retry_delay(10, 30), worker.MAX_RETRY_BACKOFF)


@unittest.skipIf(worker is None, "worker dependencies are not installed")
class ClaimTests(unittest.TestCase):
    def test_claim_respects_backoff_and_does_not_clear_the_last_error(self):
        ctx = FakeContext(max_attempts=3)

        self.assertIsNone(worker.claim(ctx))

        query, update, _kwargs = ctx.requests.claims[0]
        self.assertEqual(query["status"], "queued")
        self.assertEqual(len(query["$and"]), 2)  # attempts cap + nextAttemptAt due
        self.assertEqual(update["$inc"], {"attempts": 1})
        self.assertIn("nextAttemptAt", update["$unset"])
        # The previous failure stays visible until the new attempt succeeds or fails.
        self.assertNotIn("error", update["$set"])


@unittest.skipIf(worker is None, "worker dependencies are not installed")
class FailureFieldTests(unittest.TestCase):
    def test_failure_fields_carry_code_detail_and_sentence(self):
        error = TtsError("boom", code="render_failed", detail="ffmpeg exited 1")
        error.context.update({"phase": "render", "chapterIndex": 2, "sentenceIndex": 7})

        fields = worker._failure_fields(error)

        self.assertEqual(fields["errorCode"], "render_failed")
        self.assertEqual(fields["error"], "boom")
        self.assertEqual(fields["errorDetail"], "ffmpeg exited 1")
        self.assertEqual(fields["failedChapterIndex"], 2)
        self.assertEqual(fields["failedSentenceIndex"], 7)

    def test_requeue_for_retry_schedules_the_next_attempt(self):
        ctx = FakeContext()
        error = TransientProviderError("timeout", detail="status=503")

        before = datetime.now(timezone.utc)
        worker.requeue_for_retry(ctx, {"_id": "req-1"}, error, 60)
        fields = ctx.requests.updates[0][1]["$set"]

        self.assertEqual(fields["status"], "queued")
        self.assertEqual(fields["errorCode"], "provider_unavailable")
        self.assertGreaterEqual(fields["nextAttemptAt"], before + timedelta(seconds=59))

    def test_fail_records_a_terminal_state(self):
        ctx = FakeContext()
        error = TtsError("no key", code="missing_api_key", detail="TEXT_TO_SPEECH_API_KEY is not set")

        worker.fail(ctx, {"_id": "req-2"}, error)
        query, update = ctx.requests.updates[0]

        self.assertEqual(query, {"_id": "req-2"})
        self.assertEqual(update["$set"]["status"], "failed")
        self.assertEqual(update["$set"]["errorCode"], "missing_api_key")
        self.assertIn("failedAt", update["$set"])
        self.assertIn("nextAttemptAt", update["$unset"])


if __name__ == "__main__":
    unittest.main()
