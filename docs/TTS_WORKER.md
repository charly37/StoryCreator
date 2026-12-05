# Text-to-Speech Worker

StoryCreator can queue narrated audio for a story. The request is stored in MongoDB, a long-running
Python worker synthesizes one clip per sentence, and three playable renders are assembled from those
clips: the story in `lang1`, the story in `lang2`, and a bilingual version that alternates between
them sentence by sentence.

```mermaid
flowchart LR
  UI[My Stories / Review page] -->|POST /api/tts-requests| API[StoryCreator API]
  API -->|upsert status=queued| Q[(ttsrequests)]
  W[TtsWorker.py] -->|claim| Q
  W -->|one call per sentence| EL[ElevenLabs]
  W -->|clips/{voice}/{sha256}.mp3| FS[(AUDIO_PATH hostPath)]
  W -->|renders/{story}/{hash}/{variant}.mp3| FS
  W -->|TtsRender rows| R[(ttsrenders)]
  API -->|GET /api/stories/:id/audio/:variant| FS
  UI -->|audio element| API
```

---

## Components

| Path | Purpose |
|---|---|
| `src/models/TtsRequest.ts` | Queue document — one per `(story, language)` |
| `src/models/TtsRender.ts` | Derived renders — one per `(story, text version, variant)` |
| `src/routes/tts.ts` | `POST /api/tts-requests`, `GET /api/tts-requests?storyIds=…` |
| `src/routes/storyAudio.ts` | `GET /api/stories/:id/audio`, `GET /api/stories/:id/audio/:variant` |
| `TtsWorker/TtsWorker.py` | Claim loop, synthesis, render orchestration |
| `TtsWorker/logging_setup.py` | Console handler: timestamp, padded level, optional colour |
| `TtsWorker/tts_provider.py` | ElevenLabs + fake provider |
| `TtsWorker/audio_render.py` | LUFS normalization and clip concatenation (pydub) |
| `TtsWorker/voices.py` | Voice catalog (one voice per language) |
| `pythonDockerBaseImage/Dockerfile` | Ships the worker plus `ffmpeg` in `storycreator-scripts` |
| `helm/story-creator/templates/tts-worker-deployment.yaml` | Deployment (`<release>-tts-worker`) |
| `helm/story-creator/values.yaml` | `audio.*`, `ttsWorker.*`, `resources.ttsWorker` |

This worker talks **directly to MongoDB** — it needs the whole queue, not one story — and it writes
files to a shared volume.

---

## How work flows

1. The author clicks **Request audio** on My Stories or the Review page. The API upserts one
   `TtsRequest` per language with `status: "queued"` and returns `202`.
2. The worker claims the oldest queued request (`status → processing`, `attempts += 1`) and resolves
   the story's sentences for that language. A request waiting on a retry backoff (`nextAttemptAt`
   in the future) is skipped until it becomes due.
3. Each sentence becomes a clip at `clips/{voiceId}/{sha256(text)}.mp3`. If the file already exists the
   provider is **not** called, so re-running is free and a crash resumes at the first missing sentence.
4. The clip manifest and a `storyHash` (a hash of both language tracks) are written to the request
   document.
5. The language's monologue is assembled and recorded in `ttsrenders`; the request becomes `done`.
6. If the other language is already `done` for the same `storyHash`, the **bilingual** render is
   assembled and recorded too.

Renders are derived artifacts: they can be deleted and rebuilt from the clips at any time. A new
`storyHash` produces new render rows rather than overwriting old ones, so the API can simply serve the
newest row per variant and stale audio disappears from the UI by itself.

---

## Storage layout

Everything lives under `AUDIO_PATH` (default `/app/audio`, mounted from the node's `audio.hostPath`):

```
clips/{voiceId}/{sha256(text)}.mp3                     # content-addressed, shared across stories
renders/{storyId}/{storyHash16}/lang1.mp3
renders/{storyId}/{storyHash16}/lang2.mp3
renders/{storyId}/{storyHash16}/bilingual.mp3
```

Clips hold the provider's bytes verbatim; normalization happens at render time, which keeps the
content hash meaningful.

---

## Assembly rules

Ported from `PortugueseLearning/vocal_lesson_creator/combine_mp3.py`:

| Rule | Value |
|---|---|
| Per-clip loudness | −16 LUFS (ITU-R BS.1770), RMS dBFS fallback below 400 ms |
| Final mix | peak-normalized with `headroom=0.1` |
| Gap between sentences | 250 ms |
| Gap at a language switch | 700 ms |
| Gap at a chapter boundary | 1200 ms |
| Encoding | Disk-backed PCM staging, then one ffmpeg MP3 encode at 128 kb/s |

PortugueseLearning's 1300/2000 ms gaps are tuned for vocabulary recall drills and would make
narration crawl, which is why they are shorter here.

**Bilingual order** is native-first, per sentence: `s1.lang1, s1.lang2, s2.lang1, s2.lang2, …` — the
same "familiar language first" convention as the vocabulary lessons.

Render assembly decodes, normalizes, and writes one sentence clip at a time to a temporary WAV under
`AUDIO_PATH/.tts-render-tmp`; ffmpeg then applies the final peak gain and encodes the MP3. This keeps
decoded audio memory bounded by the largest individual clip instead of the full story. Scratch disk
use grows with render duration (about 303 MiB per hour at 44.1 kHz mono 16-bit PCM). Temporary workspaces
are removed after each render; workspaces older than 24 hours are cleaned at worker startup after a crash.

---

## Voice catalog

`TtsWorker/voices.py` maps a language code to an ElevenLabs voice ID. Only `pt`, `fr` and `en` are
curated today (copied from PortugueseLearning); every other language falls back to `DEFAULT_VOICE`
and logs a one-time warning. Set `TTS_VOICE` (or `ttsWorker.voice` in Helm) to override every language,
which is handy for testing.

---

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `MONGODB_URI` | yes | — | Same connection string as the app |
| `TEXT_TO_SPEECH_API_KEY` | yes unless faking | — | ElevenLabs key |
| `AUDIO_PATH` | no | `./audio` | Root for clips and renders |
| `TTS_PROVIDER` | no | `elevenlabs` | `fake` writes silence and spends no credits |
| `TTS_VOICE` | no | — | Voice override for every language |
| `TTS_SPEED` | no | `0.75` | Provider speech speed (0.75 matches PortugueseLearning) |
| `TTS_MAX_ATTEMPTS` | no | `3` | Attempts before a request is marked failed |
| `TTS_RETRY_BACKOFF_SECONDS` | no | `30` | Base delay before retrying a transient provider error; doubles per attempt, capped at 300 s. `0` disables automatic retries |
| `TTS_API_DELAY` | no | `0.5` | Seconds between provider calls |
| `POLL_INTERVAL` | no | `5` | Seconds to wait when the queue is empty |
| `LOG_LEVEL` | no | `info` | Accepts pino-style or Python-style names; `--log-level` overrides it. `pymongo`/`elevenlabs`/`httpx`/`urllib3` are pinned to WARNING so `debug` does not dump driver traffic |
| `TTS_LOG_COLOR` | no | auto | `always` \| `never`; defaults to colour only on an interactive terminal (`NO_COLOR` also disables it) |

Console output is one record per line and UTC with milliseconds, so it correlates with the
Node app and VictoriaLogs. `TtsWorker/logging_setup.py` owns the handler and is configured
from `main()` after the flags are parsed, which is why `--log-level` now works:

```
2026-12-05T13:59:35.123Z INFO     tts-worker Watching ttsrequests from /app/audio (poll 5.0s, max attempts 3, retry backoff 30s)
2026-12-05T13:59:41.907Z WARNING  tts-worker Request 6b13... hit provider_unavailable on attempt 1/3; retrying in 30s
```

---

## Running locally

The fake provider exercises the entire pipeline — clips, LUFS normalization, renders, Mongo
bookkeeping — without a key or a credit:

```bash
pip install -r TtsWorker/requirements.txt        # needs ffmpeg on PATH
MONGODB_URI="mongodb+srv://..." TTS_PROVIDER=fake \
  AUDIO_PATH=./audio python -u TtsWorker/TtsWorker.py --once
```

To exercise the failure path end to end (request failed in MongoDB, alert on the Review page, red
chip on My Stories) without spending credits, set `TTS_FAKE_ERROR`:

```bash
TTS_FAKE_ERROR=quota python -u TtsWorker/TtsWorker.py --once     # fails, not retried
TTS_FAKE_ERROR=transient python -u TtsWorker/TtsWorker.py --once # retried, then max_attempts
TTS_FAKE_ERROR=invalid python -u TtsWorker/TtsWorker.py --once   # fails immediately
```

Output:

```
2026-12-05T13:59:35.123Z INFO     tts-worker Using fake TTS provider (silence; no credits consumed)
2026-12-05T13:59:35.124Z INFO     tts-worker Watching ttsrequests from /workspace/StoryCreator/audio (poll 5.0s, max attempts 3, retry backoff 30s)
2026-12-05T13:59:35.130Z INFO     tts-worker Claimed request 6731...: story 6730... (lang1), attempt 1
2026-12-05T13:59:35.131Z INFO     tts-worker Synthesizing 40 sentence(s) for story 6730... (lang1, language=fr, voice=ICk609TItINMseDpChFt)
2026-12-05T13:59:41.555Z INFO     tts-worker Clips ready for story 6730... (lang1): 40 synthesized, 0 reused
2026-12-05T13:59:44.902Z INFO     tts-worker Rendered lang1 for story 6730... (312.4s, 5012233 bytes)
2026-12-05T13:59:44.903Z INFO     tts-worker Waiting for lang2 before composing the bilingual render of story 6730...
```

Useful flags:

| Flag | Effect |
|---|---|
| `--once` | Drain the queue then exit |
| `--dry-run` | List queued work; synthesize nothing, write nothing |
| `--force` | Re-synthesize clips that already exist |
| `--audio-dir`, `--poll-interval`, `--max-attempts`, `--api-delay`, `--retry-backoff`, `--log-level` | Override the env vars |

Inspect state:

```bash
mongosh "$MONGODB_URI" --eval 'db.ttsrequests.find({}, {status:1, phase:1, progress:1, error:1, errorCode:1, attempts:1}).pretty()'
mongosh "$MONGODB_URI" --eval 'db.ttsrenders.find().sort({createdAt:-1}).limit(6).pretty()'
find ./audio -name '*.mp3' | head
```

---

## Failure reporting

Every failure is written on the request document so the author sees it in the UI and an operator can
reconstruct what happened:

| Field | Meaning |
|---|---|
| `errorCode` | Stable code, translated by the client |
| `error` | One-line summary (no secrets, no HTTP headers) |
| `errorDetail` | Sanitised provider response (`status`, `code`, `message`, `request_id`); DB only |
| `phase` | `synthesize` or `render` — which step failed |
| `failedChapterIndex` / `failedSentenceIndex` | The sentence being synthesized when it failed |
| `attempts` | How many claims it took |
| `failedAt` | Terminal failure timestamp |

| `errorCode` | Retried? | Typical cause / fix |
|---|---|---|
| `quota_exceeded` | no | ElevenLabs credits exhausted — top up, then re-request the audio |
| `invalid_api_key` | no | Key rejected (401/403) — check the `text-to-speech-api-key` secret |
| `invalid_request` | no | Provider rejected the payload (unknown voice, bad text) |
| `rate_limited` | yes (429) | Provider throttling |
| `provider_unavailable` | yes | Timeout, connection error or 5xx |
| `render_failed` | no | pydub/ffmpeg could not assemble the MP3 (disk, corrupt clip) |
| `no_sentences` | no | The story has no text in that language |
| `story_not_found` | no | The story was deleted before the audio job ran |
| `audio_path_unwritable` | no | `AUDIO_PATH` permissions (see the chown note below) |
| `missing_api_key` | no | `TEXT_TO_SPEECH_API_KEY` is unset in the worker pod |
| `max_attempts` | no | A retryable error kept failing; last cause is in `errorDetail` |

Quota exhaustion is deliberately not retried: only the account owner can add credits, and an
automatic retry would just fail again. The author sees "Audio generation failed" with a top-up hint
and re-requests from Review or My Stories; clips already on disk are reused, so the resumed run only
synthesizes what is missing.

The client only renders the translated code plus a short hint. The raw provider message stays in
`errorDetail` for operators.

## Investigating a failed request

```bash
# What failed, why, where, and how many attempts it took
mongosh "$MONGODB_URI" --eval 'db.ttsrequests.find(
  {status:"failed"},
  {storyId:1, lang:1, errorCode:1, error:1, errorDetail:1, attempts:1,
   failedChapterIndex:1, failedSentenceIndex:1, failedAt:1}
).sort({failedAt:-1}).pretty()'

# One story's requests
mongosh "$MONGODB_URI" --eval 'db.ttsrequests.find({storyId: ObjectId("<id>")}).pretty()'
```

Worker log lines carry the request id, code, attempt and sentence, e.g.
`ERROR Request 6b13... failed (quota_exceeded, attempt 1/3): ElevenLabs quota exceeded`. In
VictoriaLogs query the request id or the story id:
`_msg:"6b13debe75cad31b2c8e41dd"`.

## Reliability model

There is **no heartbeat, lease or sweeper**. Instead:

- on startup the worker requeues any document left in `processing` (a crashed run);
- documents that already reached `TTS_MAX_ATTEMPTS` are marked `failed` with `errorCode:
  "max_attempts"`;
- clips are content-addressed, so a requeued job resumes at the first sentence with no clip;
- re-requesting from the UI resets `attempts` to `0` and clears the failure fields;
- transient provider errors (timeouts, 429, 5xx) are requeued with an exponential backoff
  (`TTS_RETRY_BACKOFF_SECONDS`) and fail with `max_attempts` once `TTS_MAX_ATTEMPTS` is reached;
- quota exhaustion, a bad key and invalid requests fail immediately with their own `errorCode` — no
  retry loop and no worker-wide pause.

This is only safe because the Deployment runs **one replica**. The Kubernetes job alternatives used in
PortugueseLearning (`concurrencyPolicy: Forbid`, `backoffLimit`) do not apply to a long-running
Deployment.

---

## Deploying

```bash
# Create the hostPath on the NODE (not your laptop), owned by the uid the pods run as.
# Without the chown the mount succeeds and the worker fails on its first write.
sudo mkdir -p /home/ubuntu/StoryCreator/audio
sudo chown -R 1000:1000 /home/ubuntu/StoryCreator/audio
sudo chmod 775 /home/ubuntu/StoryCreator/audio

kubectl -n story-creator patch secret story-creator-secrets --type merge \
  -p '{"stringData":{"text-to-speech-api-key":"sk_..."}}'

helm upgrade story-creator helm/story-creator \
  --set ttsWorker.enabled=true --set image.tag=dev-abc1234

kubectl -n story-creator logs deploy/story-creator-tts-worker -f
```

| Value | Default | Notes |
|---|---|---|
| `ttsWorker.enabled` | `false` | Creates the Deployment |
| `ttsWorker.pollInterval` | `5` | Keep small; audio is user-triggered |
| `ttsWorker.provider` | `elevenlabs` | Set `fake` to smoke-test in-cluster |
| `ttsWorker.speed` | `0.75` | Slower than natural pace; raise towards `1.0` for normal narration |
| `ttsWorker.maxAttempts` | `3` | |
| `ttsWorker.voice` | `""` | Overrides the catalog for every language |
| `audio.hostPath` | `/home/ubuntu/StoryCreator/audio` | Must exist before `helm upgrade` |
| `audio.mountPath` | `/app/audio` | Read-only in the app, read-write in the worker |

---

## Troubleshooting

| Symptom | Cause |
|---|---|
| `MountVolume.SetUp failed for volume "audio" : hostPath type check failed` | The directory does not exist **on the node**. `sudo mkdir -p <audio.hostPath>` there — creating it locally has no effect |
| Starts, then fails on the first write with `Permission denied` | The hostPath is owned by root. `sudo chown -R 1000:1000 <audio.hostPath>` |
| `AUDIO_PATH ... is not writable by uid 1000` | Same as above; the worker probes write access on startup and prints the fix |
| `TEXT_TO_SPEECH_API_KEY is not set` | Secret key missing, or `ttsWorker.provider` left at `elevenlabs` without a key |
| Request stuck in `processing` | The pod died mid-run; restart it (or let the Deployment restart it) — startup requeues orphans |
| Request `failed` with `Max attempts reached` | Three consecutive failures; re-request from the UI to reset `attempts` |
| `failed` with `errorCode: "quota_exceeded"` | Credits ran out. Top up ElevenLabs, then re-request the audio — the worker does **not** retry quota errors |
| `failed` with `errorCode: "max_attempts"` | A retryable error (timeout/429/5xx) kept failing; the last cause is in `errorDetail` |
| `failed` with `errorCode: "invalid_api_key"` | The `text-to-speech-api-key` secret is wrong or revoked |
| `failed` with `errorCode: "render_failed"` | pydub/ffmpeg could not assemble the MP3; check disk space and the clip files |
| `AUDIO_NOT_READY` from the API | The render row does not exist yet — check the worker log for the story id |
| `AUDIO_MISSING` from the API | Mongo has a render row but the file is gone — re-request, or check the volume mount |
| Bilingual render never appears | Only one language was requested, or the other language's request is not `done` |
| Audio sounds clipped or quiet | Look for the LUFS/mix log lines; a clip under 400 ms uses the RMS fallback |

Related documentation: [API](API.md) · [Design](design.md) · [Logging](LOGGING.md)
