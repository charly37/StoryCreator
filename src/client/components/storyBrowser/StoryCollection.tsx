import React from 'react';
import { Grid } from '@mui/material';
import type { StorySummary } from '../../types/storySummary';
import type { ViewMode } from '../../hooks/useStoryViewMode';

interface StoryCollectionProps {
  stories: StorySummary[];
  mode: ViewMode;
  renderCard: (story: StorySummary) => React.ReactNode;
}

/** Responsive grid/list container shared by Browse and My Stories. */
const StoryCollection: React.FC<StoryCollectionProps> = ({ stories, mode, renderCard }) => (
  <Grid container spacing={3}>
    {stories.map((story) => (
      <Grid key={story._id} size={mode === 'grid' ? { xs: 12, sm: 6, md: 4 } : { xs: 12 }}>
        {renderCard(story)}
      </Grid>
    ))}
  </Grid>
);

export default StoryCollection;
