import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, CircularProgress, Container, Pagination, Typography, Alert,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import StoryCard from './storyBrowser/StoryCard';
import StoryCollection from './storyBrowser/StoryCollection';
import StoryFiltersBar from './storyBrowser/StoryFiltersBar';
import StoryViewToggle from './storyBrowser/StoryViewToggle';
import { useStoryViewMode } from '../hooks/useStoryViewMode';
import { EMPTY_STORY_FILTERS, StoryFilterValues } from '../utils/storyFilters';
import { formatRelativeDate } from '../utils/relativeDate';
import type { StorySummary } from '../types/storySummary';

const StoriesPage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const [viewMode, setViewMode] = useStoryViewMode();
  const [stories, setStories] = useState<StorySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<StoryFilterValues>(EMPTY_STORY_FILTERS);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const fetchStories = useCallback(async (currentPage: number) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ page: String(currentPage) });
      if (filters.search) params.set('search', filters.search);
      if (filters.nativeLang) params.set('nativeLang', filters.nativeLang);
      if (filters.learningLang) params.set('learningLang', filters.learningLang);
      if (filters.level) params.set('level', filters.level);
      if (filters.hasAudio) params.set('hasAudio', 'true');

      const res = await fetch(`/api/stories?${params}`);
      if (!res.ok) throw new Error('Failed to fetch');
      const data = await res.json();
      setStories(data.stories || []);
      setTotalPages(data.pages || 1);
    } catch {
      setError('Failed to load stories.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    setPage(1);
    fetchStories(1);
  }, [fetchStories]);

  const handlePageChange = (_: React.ChangeEvent<unknown>, value: number) => {
    setPage(value);
    fetchStories(value);
    window.scrollTo(0, 0);
  };

  const storyMeta = (story: StorySummary) => {
    const author = story.authorName ? `${t('stories.by')} ${story.authorName} · ` : '';
    const aiPart = (story.aiCallCount ?? 0) > 0 || story.isAIGenerated
      ? ` · ${t('stories.aiCalls', { count: Math.max(story.aiCallCount ?? 0, story.isAIGenerated ? 1 : 0) })}`
      : '';
    return `${author}${t('stories.sentences', { count: story.sentenceCount })} · ${t('stories.updatedAgo', { when: formatRelativeDate(story.updatedAt, i18n.language) })}${aiPart}`;
  };

  return (
    <Box sx={{ pt: 10, pb: 6, bgcolor: 'background.default', minHeight: '100vh' }}>
      <Container maxWidth="lg">
        <Typography variant="h4" sx={{ fontWeight: 700 }} gutterBottom>
          {t('stories.title')}
        </Typography>

        <StoryFiltersBar
          filters={filters}
          onChange={setFilters}
          endSlot={<StoryViewToggle value={viewMode} onChange={setViewMode} />}
        />

        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        ) : stories.length === 0 ? (
          <Box sx={{ textAlign: 'center', py: 8 }}>
            <Typography color="text.secondary">{t('stories.noResults')}</Typography>
          </Box>
        ) : (
          <>
            <StoryCollection
              stories={stories}
              mode={viewMode}
              renderCard={(story) => (
                <StoryCard
                  story={story}
                  mode={viewMode}
                  meta={storyMeta(story)}
                  primaryActions={(
                    <Button size="small" variant="outlined" onClick={() => navigate(`/stories/${story._id}`)}>
                      {t('stories.readStory')}
                    </Button>
                  )}
                />
              )}
            />

            {totalPages > 1 && (
              <Box sx={{ display: 'flex', justifyContent: 'center', mt: 4 }}>
                <Pagination count={totalPages} page={page} onChange={handlePageChange} color="primary" size="small" sx={{ '& .MuiPagination-ul': { flexWrap: 'nowrap' } }} />
              </Box>
            )}
          </>
        )}
      </Container>
    </Box>
  );
};

export default StoriesPage;
