import React from 'react';
import { ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import ViewListIcon from '@mui/icons-material/ViewList';
import { useTranslation } from 'react-i18next';
import type { ViewMode } from '../../hooks/useStoryViewMode';

interface StoryViewToggleProps {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
}

/** Grid/list switch shared by the Browse and My Stories pages. */
const StoryViewToggle: React.FC<StoryViewToggleProps> = ({ value, onChange }) => {
  const { t } = useTranslation();

  return (
    <ToggleButtonGroup
      value={value}
      exclusive
      size="small"
      aria-label={t('stories.viewMode')}
      onChange={(_event, next: ViewMode | null) => {
        if (next) onChange(next);
      }}
    >
      <ToggleButton value="grid" aria-label={t('stories.viewGrid')}>
        <Tooltip title={t('stories.viewGrid')}>
          <ViewModuleIcon fontSize="small" />
        </Tooltip>
      </ToggleButton>
      <ToggleButton value="list" aria-label={t('stories.viewList')}>
        <Tooltip title={t('stories.viewList')}>
          <ViewListIcon fontSize="small" />
        </Tooltip>
      </ToggleButton>
    </ToggleButtonGroup>
  );
};

export default StoryViewToggle;
