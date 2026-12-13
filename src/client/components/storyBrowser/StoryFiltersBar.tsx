import React from 'react';
import {
  Box, Chip, FormControl, InputAdornment, InputLabel, MenuItem, Select, TextField,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import { useTranslation } from 'react-i18next';
import { LANGUAGES } from '../../utils/languages';
import { LEVELS, getLevelColor } from '../../utils/storyLevels';
import type { StoryFilterValues } from '../../utils/storyFilters';

interface StoryFiltersBarProps {
  filters: StoryFilterValues;
  onChange: (filters: StoryFilterValues) => void;
  /** Extra control rendered at the end of the row (e.g. the view-mode toggle). */
  endSlot?: React.ReactNode;
}

/** Search + language/level/audio filters, shared by Browse and My Stories. */
const StoryFiltersBar: React.FC<StoryFiltersBarProps> = ({ filters, onChange, endSlot }) => {
  const { t } = useTranslation();

  const patch = (values: Partial<StoryFilterValues>) => onChange({ ...filters, ...values });

  return (
    <Box sx={{ display: 'flex', gap: 2, mb: 3, flexWrap: 'wrap', alignItems: 'center' }}>
      <TextField
        placeholder={t('stories.searchPlaceholder')}
        value={filters.search}
        onChange={(e) => patch({ search: e.target.value })}
        size="small"
        sx={{ flexGrow: 1, minWidth: { xs: '100%', sm: 220 } }}
        slotProps={{
          input: {
            startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>,
          },
        }}
      />

      <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 150 } }}>
        <InputLabel>{t('stories.filterNativeLang')}</InputLabel>
        <Select
          value={filters.nativeLang}
          label={t('stories.filterNativeLang')}
          onChange={(e) => patch({ nativeLang: e.target.value })}
        >
          <MenuItem value="">{t('stories.allLanguages')}</MenuItem>
          {LANGUAGES.map((l) => (
            <MenuItem key={l.code} value={l.code}>{l.name}</MenuItem>
          ))}
        </Select>
      </FormControl>

      <FormControl size="small" sx={{ minWidth: { xs: '100%', sm: 160 } }}>
        <InputLabel>{t('stories.filterLearningLang')}</InputLabel>
        <Select
          value={filters.learningLang}
          label={t('stories.filterLearningLang')}
          onChange={(e) => patch({ learningLang: e.target.value })}
        >
          <MenuItem value="">{t('stories.allLanguages')}</MenuItem>
          {LANGUAGES.map((l) => (
            <MenuItem key={l.code} value={l.code}>{l.name}</MenuItem>
          ))}
        </Select>
      </FormControl>

      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
        <Chip
          label={t('stories.allLevels')}
          onClick={() => patch({ level: '' })}
          color={filters.level === '' ? 'primary' : 'default'}
          variant={filters.level === '' ? 'filled' : 'outlined'}
        />
        {LEVELS.map((lv) => (
          <Chip
            key={lv}
            label={t(`levels.${lv}`)}
            onClick={() => patch({ level: lv })}
            color={filters.level === lv ? getLevelColor(lv) : 'default'}
            variant={filters.level === lv ? 'filled' : 'outlined'}
          />
        ))}
      </Box>

      <Chip
        icon={<VolumeUpIcon />}
        label={t('stories.filterAudio')}
        onClick={() => patch({ hasAudio: !filters.hasAudio })}
        color={filters.hasAudio ? 'primary' : 'default'}
        variant={filters.hasAudio ? 'filled' : 'outlined'}
      />

      {endSlot && <Box sx={{ ml: { xs: 0, sm: 'auto' } }}>{endSlot}</Box>}
    </Box>
  );
};

export default StoryFiltersBar;
