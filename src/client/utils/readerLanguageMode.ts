/**
 * Language display modes for the story reader.
 *
 * `lang1` is the author's native language, `lang2` the language being learned.
 * Readers can display both languages at once, or a single language with the other
 * available on demand through the reveal controls.
 */
export type ReaderLanguageMode = 'both' | 'lang1' | 'lang2';

export const READER_LANGUAGE_MODE_STORAGE_KEY = 'storyReaderLanguageMode';
export const DEFAULT_READER_LANGUAGE_MODE: ReaderLanguageMode = 'lang2';

export interface ReaderLinePair {
  lang1: string;
  lang2: string;
}

export interface ReaderLines {
  /** Text shown prominently for the selected mode. */
  primary: string;
  /** Text shown below or on reveal; empty when it would duplicate the primary. */
  secondary: string;
}

export function isReaderLanguageMode(value: unknown): value is ReaderLanguageMode {
  return value === 'both' || value === 'lang1' || value === 'lang2';
}

/** Unknown or missing stored values fall back to the learning language (lang2). */
export function parseReaderLanguageMode(value: unknown): ReaderLanguageMode {
  return isReaderLanguageMode(value) ? value : DEFAULT_READER_LANGUAGE_MODE;
}

export function readStoredReaderLanguageMode(): ReaderLanguageMode {
  try {
    return parseReaderLanguageMode(localStorage.getItem(READER_LANGUAGE_MODE_STORAGE_KEY));
  } catch {
    return DEFAULT_READER_LANGUAGE_MODE;
  }
}

export function writeStoredReaderLanguageMode(mode: ReaderLanguageMode): void {
  try {
    localStorage.setItem(READER_LANGUAGE_MODE_STORAGE_KEY, mode);
  } catch {
    // Private-mode browsers and storage-disabled contexts: the mode still works
    // for the current visit, it just is not remembered.
  }
}

/**
 * Decide which text belongs in the primary and secondary lines.
 *
 * - `both`: both languages are shown at once (learning language first).
 * - `lang1` / `lang2`: the selected language is primary; the other is only shown
 *   when `revealed` is true.
 *
 * If the selected side is empty (incomplete draft), the other language is promoted
 * to primary so the reader never sees a blank card; the secondary then stays empty
 * to avoid repeating the same text.
 */
export function resolveReaderLines(
  source: ReaderLinePair,
  mode: ReaderLanguageMode,
  revealed: boolean
): ReaderLines {
  const lang1 = typeof source.lang1 === 'string' ? source.lang1.trim() : '';
  const lang2 = typeof source.lang2 === 'string' ? source.lang2.trim() : '';

  // Both mode keeps today's hierarchy: learning language first, native second.
  const preferred = mode === 'lang1' ? lang1 : lang2;
  const fallback = mode === 'lang1' ? lang2 : lang1;

  const primary = preferred || fallback;
  const other = primary === preferred ? fallback : '';
  const showSecondary = mode === 'both' || revealed;
  const secondary = showSecondary && other && other !== primary ? other : '';

  return { primary, secondary };
}
