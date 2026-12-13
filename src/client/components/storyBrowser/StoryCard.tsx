import React, { useState } from 'react';
import {
  Box, Button, Card, CardActions, CardContent, Chip, IconButton, ListItemIcon,
  Menu, MenuItem, Typography,
} from '@mui/material';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import VolumeUpIcon from '@mui/icons-material/VolumeUp';
import { useTranslation } from 'react-i18next';
import type { StorySummary } from '../../types/storySummary';
import type { ViewMode } from '../../hooks/useStoryViewMode';
import { getLanguageName } from '../../utils/languages';
import { getAIModelLabel } from '../../utils/aiModels';
import { formatSeedPreview } from '../../utils/seedPreview';
import { getLevelColor } from '../../utils/storyLevels';

export interface StoryMenuAction {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  color?: 'inherit' | 'error' | 'warning' | 'success';
}

interface StoryCardProps {
  story: StorySummary;
  mode: ViewMode;
  /** Shown when `title.lang1` is empty (e.g. an untitled draft). */
  fallbackTitle?: string;
  /** Page-specific chips rendered after the standard badges. */
  badges?: React.ReactNode;
  /** Caption under the seed preview (author/date stats). */
  meta?: React.ReactNode;
  /** Always-visible actions (grid) or leading actions (list). */
  primaryActions?: React.ReactNode;
  /** Overflow menu in grid mode, inline buttons in list mode. */
  menuActions?: StoryMenuAction[];
}

/**
 * Story tile shared by Browse and My Stories. Grid mode keeps the action row
 * compact (primary buttons + overflow menu); list mode renders every action inline.
 */
const StoryCard: React.FC<StoryCardProps> = ({
  story, mode, fallbackTitle, badges, meta, primaryActions, menuActions,
}) => {
  const { t } = useTranslation();
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);

  const content = (
    <>
      <Box sx={{ display: 'flex', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
        <Chip label={t(`levels.${story.level}`)} color={getLevelColor(story.level)} size="small" />
        <Chip
          label={`${getLanguageName(story.nativeLanguage)} → ${getLanguageName(story.learningLanguage)}`}
          size="small"
          variant="outlined"
        />
        <Chip
          label={
            story.isAIGenerated
              ? t('stories.aiModelTag', { model: getAIModelLabel(story.aiModel, story.aiReasoningEffort) })
              : t('stories.manualTag')
          }
          size="small"
          color={story.isAIGenerated ? 'info' : 'default'}
          variant="outlined"
        />
        {story.creationSource === 'api' && story.createdViaApiKeyName && (
          <Chip
            label={t('stories.apiSourceTag', { keyName: story.createdViaApiKeyName })}
            size="small"
            color="secondary"
            variant="outlined"
          />
        )}
        {story.hasAudio && (
          <Chip
            icon={<VolumeUpIcon />}
            label={t('stories.audioTag')}
            size="small"
            color="success"
            variant="outlined"
          />
        )}
        {badges}
      </Box>

      <Typography variant="h6" sx={{ fontWeight: 600 }} gutterBottom noWrap>
        {story.title.lang1 || fallbackTitle || ''}
      </Typography>
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{
          mt: 0.5,
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {formatSeedPreview(story.seed) || t('stories.seedUnavailable')}
      </Typography>
      {meta && (
        <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
          {meta}
        </Typography>
      )}
    </>
  );

  const hasActions = Boolean(primaryActions) || Boolean(menuActions?.length);

  if (mode === 'list') {
    return (
      <Card elevation={2}>
        <CardContent>{content}</CardContent>
        {hasActions && (
          <CardActions sx={{ px: 2, pb: 2, pt: 0, gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            {primaryActions}
            {menuActions?.map((action) => (
              <Button
                key={action.key}
                size="small"
                startIcon={action.icon}
                color={
                  action.color === 'error' || action.color === 'warning' || action.color === 'success'
                    ? action.color
                    : 'primary'
                }
                disabled={action.disabled}
                onClick={action.onClick}
              >
                {action.label}
              </Button>
            ))}
          </CardActions>
        )}
      </Card>
    );
  }

  return (
    <Card elevation={2} sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardContent sx={{ flexGrow: 1, pb: 1 }}>{content}</CardContent>
      {hasActions && (
        <CardActions sx={{ px: 2, pb: 2, pt: 0, gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          {primaryActions}
          {menuActions && menuActions.length > 0 && (
            <>
              <IconButton
                size="small"
                aria-label={t('common.moreActions')}
                onClick={(event) => setMenuAnchor(event.currentTarget)}
              >
                <MoreVertIcon fontSize="small" />
              </IconButton>
              <Menu
                anchorEl={menuAnchor}
                open={Boolean(menuAnchor)}
                onClose={() => setMenuAnchor(null)}
              >
                {menuActions.map((action) => (
                  <MenuItem
                    key={action.key}
                    disabled={action.disabled}
                    onClick={() => {
                      setMenuAnchor(null);
                      action.onClick();
                    }}
                  >
                    {action.icon && <ListItemIcon>{action.icon}</ListItemIcon>}
                    <Typography
                      variant="body2"
                      color={action.color === 'error' ? 'error' : 'inherit'}
                    >
                      {action.label}
                    </Typography>
                  </MenuItem>
                ))}
              </Menu>
            </>
          )}
        </CardActions>
      )}
    </Card>
  );
};

export default StoryCard;
