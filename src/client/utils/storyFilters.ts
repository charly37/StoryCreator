import type { StorySummary } from '../types/storySummary';

/** Filters shared by the public Browse page and My Stories. */
export interface StoryFilterValues {
  search: string;
  nativeLang: string;
  learningLang: string;
  level: string;
  hasAudio: boolean;
}

export const EMPTY_STORY_FILTERS: StoryFilterValues = {
  search: '',
  nativeLang: '',
  learningLang: '',
  level: '',
  hasAudio: false,
};

export function hasActiveStoryFilters(filters: StoryFilterValues): boolean {
  return Boolean(
    filters.search.trim() ||
      filters.nativeLang ||
      filters.learningLang ||
      filters.level ||
      filters.hasAudio
  );
}

/**
 * Client-side predicate used by My Stories (all stories are loaded in one request).
 * Search mirrors the server's title/labels/topic matching and also checks the seed,
 * which is what the card preview shows.
 */
export function matchesStoryFilters(story: StorySummary, filters: StoryFilterValues): boolean {
  if (filters.nativeLang && story.nativeLanguage !== filters.nativeLang) return false;
  if (filters.learningLang && story.learningLanguage !== filters.learningLang) return false;
  if (filters.level && story.level !== filters.level) return false;
  if (filters.hasAudio && !story.hasAudio) return false;

  const term = filters.search.trim().toLowerCase();
  if (!term) return true;

  const haystack = [
    story.title?.lang1 ?? '',
    story.title?.lang2 ?? '',
    ...(story.labels ?? []),
    story.topic ?? '',
    story.seed ?? '',
  ];
  return haystack.some((value) => value.toLowerCase().includes(term));
}
