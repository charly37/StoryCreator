export type TtsLanguage = 'lang1' | 'lang2';
export type TtsRequestStatus = 'queued' | 'processing' | 'done' | 'failed';
export type TtsRequestPhase = 'synthesize' | 'render' | 'done';

export interface TtsRequestSummary {
  id: string;
  storyId: string;
  lang: TtsLanguage;
  status: TtsRequestStatus;
  phase: TtsRequestPhase;
  progress: { done: number; total: number };
  /** One-line failure summary; empty unless the request failed. */
  error: string;
  /** Stable code translated by the UI (`quota_exceeded`, `max_attempts`, …). */
  errorCode: string;
  attempts: number;
  failedAt: string;
  requestedAt: string;
}

export interface RequestAudioResult {
  ok: boolean;
  code?: string;
  message?: string;
  requests?: TtsRequestSummary[];
}

export interface TtsRequestListResult {
  ok: boolean;
  data: TtsRequestSummary[];
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function toSummary(value: unknown): TtsRequestSummary | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || typeof raw.storyId !== 'string') return null;
  const lang = raw.lang === 'lang1' || raw.lang === 'lang2' ? raw.lang : null;
  const status =
    raw.status === 'queued' || raw.status === 'processing' || raw.status === 'done' || raw.status === 'failed'
      ? raw.status
      : null;
  if (!lang || !status) return null;
  const phase =
    raw.phase === 'synthesize' || raw.phase === 'render' || raw.phase === 'done'
      ? raw.phase
      : 'synthesize';
  const progress =
    raw.progress && typeof raw.progress === 'object' ? (raw.progress as Record<string, unknown>) : {};
  return {
    id: raw.id,
    storyId: raw.storyId,
    lang,
    status,
    phase,
    progress: { done: asNumber(progress.done), total: asNumber(progress.total) },
    error: asString(raw.error),
    errorCode: asString(raw.errorCode),
    attempts: asNumber(raw.attempts),
    failedAt: asString(raw.failedAt),
    requestedAt: asString(raw.requestedAt),
  };
}

/**
 * Queues text-to-speech generation for one of the caller's stories.
 * Defaults to both halves of the bilingual text; the backend rejects duplicates
 * by re-queuing the existing (story, language) request instead of inserting.
 */
export async function requestAudio(
  storyId: string,
  languages?: TtsLanguage[]
): Promise<RequestAudioResult> {
  try {
    const res = await fetch('/api/tts-requests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(languages ? { storyId, languages } : { storyId }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      requests?: unknown;
      code?: unknown;
      message?: unknown;
    };
    const requests = Array.isArray(data.requests)
      ? data.requests.map(toSummary).filter((item): item is TtsRequestSummary => item !== null)
      : undefined;
    return {
      ok: res.ok,
      code: typeof data.code === 'string' ? data.code : undefined,
      message: typeof data.message === 'string' ? data.message : undefined,
      requests,
    };
  } catch {
    return { ok: false };
  }
}

/** Batched status lookup for the caller's own requests across several stories. */
export async function fetchTtsRequests(storyIds: string[]): Promise<TtsRequestListResult> {
  const unique = Array.from(new Set(storyIds.filter(Boolean)));
  if (unique.length === 0) return { ok: true, data: [] };
  try {
    const res = await fetch(`/api/tts-requests?storyIds=${encodeURIComponent(unique.join(','))}`);
    if (!res.ok) return { ok: false, data: [] };
    const payload = (await res.json().catch(() => ({}))) as { data?: unknown };
    const data = Array.isArray(payload.data)
      ? payload.data.map(toSummary).filter((item): item is TtsRequestSummary => item !== null)
      : [];
    return { ok: true, data };
  } catch {
    return { ok: false, data: [] };
  }
}

/** Collapses a story's per-language requests into one status, pending-first. */
export function summarizeStoryAudio(requests: TtsRequestSummary[]): TtsRequestStatus | null {
  if (requests.length === 0) return null;
  if (requests.some((r) => r.status === 'queued')) return 'queued';
  if (requests.some((r) => r.status === 'processing')) return 'processing';
  if (requests.some((r) => r.status === 'failed')) return 'failed';
  return 'done';
}

/** Every failure code the UI has a translated hint for. */
const AUDIO_ERROR_CODES = [
  'quota_exceeded',
  'invalid_api_key',
  'rate_limited',
  'provider_unavailable',
  'invalid_request',
  'render_failed',
  'no_sentences',
  'story_not_found',
  'audio_path_unwritable',
  'missing_api_key',
  'max_attempts',
  'unknown',
] as const;

export type AudioErrorCode = (typeof AUDIO_ERROR_CODES)[number];

/** Maps an unknown/absent worker code onto the `unknown` hint instead of rendering a raw key. */
export function audioErrorKey(code: string): AudioErrorCode {
  return (AUDIO_ERROR_CODES as readonly string[]).includes(code) ? (code as AudioErrorCode) : 'unknown';
}

export function failedAudioRequests(requests: TtsRequestSummary[]): TtsRequestSummary[] {
  return requests.filter((request) => request.status === 'failed');
}

export interface AudioFailureGroup {
  code: AudioErrorCode;
  languages: TtsLanguage[];
}

/** Groups failures by code so the UI explains each distinct cause once. */
export function groupAudioFailures(requests: TtsRequestSummary[]): AudioFailureGroup[] {
  const groups = new Map<AudioErrorCode, TtsLanguage[]>();
  for (const request of failedAudioRequests(requests)) {
    const code = audioErrorKey(request.errorCode);
    groups.set(code, [...(groups.get(code) ?? []), request.lang]);
  }
  return Array.from(groups, ([code, languages]) => ({ code, languages }));
}
