/**
 * Shape of a story in list views (`GET /api/stories` and `GET /api/stories/mine`).
 * Both endpoints omit `chapters[].sentences` for performance; `/mine` additionally
 * includes authoring fields (published/generating/staged progress).
 */
export interface StorySummary {
  _id: string;
  title: { lang1: string; lang2: string };
  nativeLanguage: string;
  learningLanguage: string;
  level: string;
  labels?: string[];
  topic?: string;
  aiModel?: string;
  aiReasoningEffort?: string;
  isAIGenerated: boolean;
  seed: string;
  authorName?: string;
  creationSource?: 'ui' | 'api';
  createdViaApiKeyName?: string;
  sentenceCount: number;
  aiCallCount: number;
  updatedAt: string;
  /** True when at least one TTS render exists for the story. */
  hasAudio?: boolean;
  published?: boolean;
  generating?: boolean;
  generationMode?: 'quick' | 'staged';
  stage?: 'setup' | 'outline' | 'chapters' | 'validation' | 'ready';
  jobProgress?: { done?: number; total?: number; currentLabel?: string };
}
