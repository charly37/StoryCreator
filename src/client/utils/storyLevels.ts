export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;

export type ChipColor = 'success' | 'warning' | 'error' | 'default';

const LEVEL_COLOR: Record<string, ChipColor> = {
  beginner: 'success',
  intermediate: 'warning',
  advanced: 'error',
};

export function getLevelColor(level: string): ChipColor {
  return LEVEL_COLOR[level] ?? 'default';
}
