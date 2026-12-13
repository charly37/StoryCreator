import { useCallback, useState } from 'react';

export type ViewMode = 'grid' | 'list';

const STORAGE_KEY = 'storyCreator.viewMode';

/**
 * Initial mode: the user's saved choice, otherwise desktop → grid / phone → list.
 * This is a one-time `matchMedia` read in a state initializer (not a responsive
 * `useMediaQuery` hook), so layout rendering itself stays CSS-only per repo convention.
 */
function resolveInitialMode(): ViewMode {
  if (typeof window === 'undefined') return 'grid';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'grid' || stored === 'list') return stored;
  } catch {
    // Ignore storage access failures (private mode, etc.).
  }
  return window.matchMedia('(min-width: 900px)').matches ? 'grid' : 'list';
}

/** Grid/list preference shared by the Browse and My Stories pages. */
export function useStoryViewMode(): [ViewMode, (mode: ViewMode) => void] {
  const [mode, setModeState] = useState<ViewMode>(resolveInitialMode);

  const setMode = useCallback((next: ViewMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Ignore storage access failures.
    }
  }, []);

  return [mode, setMode];
}
