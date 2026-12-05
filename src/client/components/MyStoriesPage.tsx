import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box, Container, Typography, Card, CardContent, CardActions, Button,
  Chip, CircularProgress, Alert, Dialog, DialogTitle, DialogContent,
  DialogContentText, DialogActions, Snackbar, Tab, Tabs, Tooltip,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import AutoStoriesIcon from '@mui/icons-material/AutoStories';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import RateReviewIcon from '@mui/icons-material/RateReview';
import RecordVoiceOverIcon from '@mui/icons-material/RecordVoiceOver';
import { useTranslation } from 'react-i18next';
import { getLanguageName } from '../utils/languages';
import { getAIModelLabel } from '../utils/aiModels';
import { formatSeedPreview } from '../utils/seedPreview';
import { formatRelativeDate } from '../utils/relativeDate';
import { cloneStory } from '../utils/cloneStory';
import {
  fetchTtsRequests,
  groupAudioFailures,
  requestAudio,
  summarizeStoryAudio,
  TtsRequestStatus,
  TtsRequestSummary,
} from '../utils/ttsRequests';
import { AppUser } from '../App';

interface StoryCard {
  _id: string;
  title: { lang1: string; lang2: string };
  nativeLanguage: string;
  learningLanguage: string;
  level: string;
  aiModel?: string;
  aiReasoningEffort?: string;
  sentenceCount: number;
  published: boolean;
  generating: boolean;
  isAIGenerated: boolean;
  creationSource?: 'ui' | 'api';
  createdViaApiKeyName?: string;
  seed: string;
  aiCallCount: number;
  updatedAt: string;
  // Staged (interactive) authoring — absent on quick/API stories.
  generationMode?: 'quick' | 'staged';
  stage?: 'setup' | 'outline' | 'chapters' | 'validation' | 'ready';
  jobProgress?: { done?: number; total?: number; currentLabel?: string };
}

const LEVEL_COLOR: Record<string, 'success' | 'warning' | 'error'> = {
  beginner: 'success',
  intermediate: 'warning',
  advanced: 'error',
};

const MyStoriesPage: React.FC<{ user: AppUser }> = ({ user }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();

  const [stories, setStories] = useState<StoryCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<StoryCard | null>(null);
  const [snackbar, setSnackbar] = useState('');
  const [cloningId, setCloningId] = useState<string | null>(null);
  const [requestingId, setRequestingId] = useState<string | null>(null);
  /** Summarised audio request status per story id. */
  const [audioStatus, setAudioStatus] = useState<Record<string, TtsRequestStatus>>({});
  /** Per-story requests, so a failure can explain itself in a tooltip. */
  const [audioRequests, setAudioRequests] = useState<Record<string, TtsRequestSummary[]>>({});

  const loadAudioStatus = useCallback(async (storyIds: string[]) => {
    const result = await fetchTtsRequests(storyIds);
    if (!result.ok) return;
    const grouped: Record<string, TtsRequestSummary[]> = {};
    result.data.forEach((request) => {
      (grouped[request.storyId] ??= []).push(request);
    });
    const next: Record<string, TtsRequestStatus> = {};
    Object.entries(grouped).forEach(([storyId, requests]) => {
      const status = summarizeStoryAudio(requests);
      if (status) next[storyId] = status;
    });
    setAudioStatus(next);
    setAudioRequests(grouped);
  }, []);

  const fetchStories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/stories/mine');
      if (!res.ok) throw new Error('Failed to fetch');
      const data: StoryCard[] = await res.json();
      setStories(data);
      void loadAudioStatus(data.map((story) => story._id));
    } catch {
      setError('Failed to load stories.');
    } finally {
      setLoading(false);
    }
  }, [loadAudioStatus]);

  useEffect(() => { fetchStories(); }, [fetchStories]);

  // Poll every 5s while any story is still being generated
  useEffect(() => {
    if (!stories.some((s) => s.generating)) return;
    const interval = setInterval(fetchStories, 5000);
    return () => clearInterval(interval);
  }, [stories, fetchStories]);

  const audioFailureHint = (storyId: string): string => {
    const [failure] = groupAudioFailures(audioRequests[storyId] ?? []);
    if (!failure) return '';
    const languages = failure.languages.map((lang) => t(`audio.lang.${lang}`)).join(' + ');
    return `${languages} — ${t(`audio.errorHint.${failure.code}`)}`;
  };

  // Poll while any story has audio in flight, so a worker failure shows up without a reload.
  const audioPending = Object.values(audioStatus).some(
    (status) => status === 'queued' || status === 'processing'
  );
  useEffect(() => {
    if (!audioPending) return;
    const interval = setInterval(() => {
      void loadAudioStatus(stories.map((story) => story._id));
    }, 5000);
    return () => clearInterval(interval);
  }, [audioPending, stories, loadAudioStatus]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await fetch(`/api/stories/${deleteTarget._id}`, { method: 'DELETE' });
      setStories((prev) => prev.filter((s) => s._id !== deleteTarget._id));
      setSnackbar(t('myStories.deleteSuccess'));
    } catch {
      setError('Failed to delete story.');
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleClone = async (story: StoryCard) => {
    setCloningId(story._id);
    try {
      const result = await cloneStory(story._id);
      if (!result.ok || !result.id) {
        setError(
          result.code === 'CREATOR_ACCESS_REQUIRED'
            ? t('editor.noCreatorAccessError')
            : result.message || t('common.cloneError')
        );
        return;
      }
      navigate(`/editor/${result.id}`);
    } finally {
      setCloningId(null);
    }
  };

  const handleRequestAudio = async (story: StoryCard) => {
    setRequestingId(story._id);
    try {
      const result = await requestAudio(story._id);
      if (!result.ok) {
        setError(
          result.code === 'CREATOR_ACCESS_REQUIRED'
            ? t('editor.noCreatorAccessError')
            : result.message || t('audio.requestFailed')
        );
        return;
      }
      setAudioStatus((prev) => ({ ...prev, [story._id]: 'queued' }));
      // Drop the previous failure so the chip's tooltip matches the new attempt.
      setAudioRequests((prev) => ({
        ...prev,
        [story._id]: (prev[story._id] ?? []).map((request) => ({
          ...request,
          status: 'queued' as const,
          errorCode: '',
          error: '',
          failedAt: '',
        })),
      }));
      setSnackbar(t('audio.requested'));
    } finally {
      setRequestingId(null);
    }
  };

  const handleTogglePublish = async (story: StoryCard) => {
    try {
      const res = await fetch(`/api/stories/${story._id}/publish`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message || 'Failed to update');
        return;
      }
      setStories((prev) =>
        prev.map((s) => (s._id === story._id ? { ...s, published: data.published } : s))
      );
      setSnackbar(data.published ? t('myStories.publishSuccess') : t('myStories.unpublishSuccess'));
    } catch {
      setError('Failed to update story.');
    }
  };

  const filtered = stories.filter((s) => {
    if (tab === 1) return !s.published;
    if (tab === 2) return s.published;
    return true;
  });

  return (
    <Box sx={{ pt: 10, pb: 6, bgcolor: 'background.default', minHeight: '100vh' }}>
      <Container maxWidth="md">
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 2,
            alignItems: { xs: 'stretch', sm: 'center' },
            mb: 3,
          }}
        >
          <Box sx={{ minWidth: 0, flex: { xs: '1 1 100%', sm: '1 1 auto' } }}>
            <Typography variant="h4" sx={{ fontWeight: 700 }}>{t('myStories.title')}</Typography>
            <Typography variant="body2" color="text.secondary">{user.username}</Typography>
          </Box>
          <Tooltip title={user.canCreateStories ? '' : t('creatorAccess.tooltip')}>
            <span>
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => navigate('/create')}
                disabled={!user.canCreateStories}
                sx={{ width: { xs: '100%', sm: 'auto' } }}
              >
                {t('wizard.entry')}
              </Button>
            </span>
          </Tooltip>
          <Tooltip title={user.canCreateStories ? '' : t('creatorAccess.tooltip')}>
            <span>
              <Button
                variant="text"
                onClick={() => navigate('/editor')}
                disabled={!user.canCreateStories}
                sx={{ width: { xs: '100%', sm: 'auto' } }}
              >
                {t('wizard.quickEntry')}
              </Button>
            </span>
          </Tooltip>
        </Box>

        {!user.canCreateStories && (
          <Alert severity="info" sx={{ mb: 2 }}>{t('creatorAccess.message')}</Alert>
        )}

        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}

        <Tabs
          value={tab}
          onChange={(_, v) => setTab(v)}
          variant="scrollable"
          allowScrollButtonsMobile
          sx={{ mb: 3 }}>
          <Tab label={t('myStories.all')} />
          <Tab label={t('myStories.drafts')} />
          <Tab label={t('myStories.published')} />
        </Tabs>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress />
          </Box>
        ) : filtered.length === 0 ? (
          <Box sx={{ textAlign: 'center', py: 6 }}>
            <Typography color="text.secondary" gutterBottom>{t('myStories.noStories')}</Typography>
            <Tooltip title={user.canCreateStories ? '' : t('creatorAccess.tooltip')}>
              <span>
                <Button
                  variant="contained"
                  onClick={() => navigate('/editor')}
                  disabled={!user.canCreateStories}
                  sx={{ mt: 1 }}
                >
                  {t('myStories.writeFirst')}
                </Button>
              </span>
            </Tooltip>
          </Box>
        ) : (
          filtered.map((story) => (
            <Card key={story._id} elevation={2} sx={{ mb: 2 }}>
              <CardContent>
                <Box sx={{ display: 'flex', gap: 1, mb: 1, flexWrap: 'wrap' }}>
                  <Chip label={t(`levels.${story.level}`)} color={LEVEL_COLOR[story.level] ?? 'default'} size="small" />
                  <Chip
                    label={`${getLanguageName(story.nativeLanguage)} → ${getLanguageName(story.learningLanguage)}`}
                    size="small" variant="outlined"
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
                  <Chip
                    label={story.published ? t('editor.published') : t('editor.draft')}
                    color={story.published ? 'success' : 'default'}
                    size="small"
                    variant={story.published ? 'filled' : 'outlined'}
                  />
                  {story.creationSource === 'api' && story.createdViaApiKeyName && (
                    <Chip
                      label={t('stories.apiSourceTag', { keyName: story.createdViaApiKeyName })}
                      color="secondary"
                      size="small"
                      variant="outlined"
                    />
                  )}
                  {story.generating && (
                    <Chip
                      icon={<AutoAwesomeIcon fontSize="small" />}
                      label={t('myStories.generating')}
                      color="secondary"
                      size="small"
                      variant="outlined"
                    />
                  )}
                  {story.generationMode === 'staged' && story.stage && story.stage !== 'ready' && (
                    <Chip
                      label={
                        story.stage === 'chapters' && story.jobProgress?.total
                          ? `${t('wizard.stageLabels.chapters')} ${story.jobProgress.done ?? 0}/${story.jobProgress.total}`
                          : t(`wizard.stageLabels.${story.stage}`)
                      }
                      color="info"
                      size="small"
                      variant="outlined"
                    />
                  )}
                  {audioStatus[story._id] && (
                    <Tooltip title={audioFailureHint(story._id)}>
                      <Chip
                        icon={<RecordVoiceOverIcon fontSize="small" />}
                        label={t(`audio.status.${audioStatus[story._id]}`)}
                        color={
                          audioStatus[story._id] === 'failed'
                            ? 'error'
                            : audioStatus[story._id] === 'queued' || audioStatus[story._id] === 'processing'
                              ? 'info'
                              : 'default'
                        }
                        size="small"
                        variant="outlined"
                      />
                    </Tooltip>
                  )}
                </Box>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  {story.title.lang1 || (story.generating ? t('myStories.untitledGenerating') : t('myStories.untitled'))}
                </Typography>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{
                    mt: 0.5,
                    mb: 0.5,
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {formatSeedPreview(story.seed) || t('stories.seedUnavailable')}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('myStories.sentences', { count: story.sentenceCount })} · {t('stories.updatedAgo', { when: formatRelativeDate(story.updatedAt, i18n.language) })}{((story.aiCallCount ?? 0) > 0 || story.isAIGenerated) ? ` · ${t('stories.aiCalls', { count: Math.max(story.aiCallCount ?? 0, story.isAIGenerated ? 1 : 0) })}` : ''}
                </Typography>
              </CardContent>
              <CardActions sx={{ px: 2, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                {story.generationMode === 'staged' && story.stage !== 'ready' && (
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={<AutoAwesomeIcon />}
                    onClick={() => navigate(`/create/${story._id}`)}
                  >
                    {t('wizard.continue')}
                  </Button>
                )}
                <Button
                  size="small" startIcon={<AutoStoriesIcon />}
                  onClick={() => navigate(`/preview/${story._id}`)}
                  disabled={story.sentenceCount === 0}
                >
                  {t('myStories.read')}
                </Button>
                {/* seed is the fallback for stories generated before isAIGenerated was added */}
                {(story.isAIGenerated || !!story.seed) && (
                  <Button
                  size="small" startIcon={<RateReviewIcon />}
                  onClick={() => navigate(`/review/${story._id}`)}
                  disabled={story.sentenceCount === 0 || story.generating}
                >
                  {t('myStories.review')}
                </Button>
                )}
                <Button
                  size="small"
                  color={story.published ? 'warning' : 'success'}
                  onClick={() => handleTogglePublish(story)}
                >
                  {story.published ? t('common.unpublish') : t('common.publish')}
                </Button>
                <Tooltip title={user.canCreateStories ? '' : t('creatorAccess.tooltip')}>
                  <span>
                    <Button
                      size="small" startIcon={<RecordVoiceOverIcon />}
                      onClick={() => handleRequestAudio(story)}
                      disabled={
                        !user.canCreateStories ||
                        story.sentenceCount === 0 ||
                        story.generating ||
                        requestingId === story._id
                      }
                    >
                      {requestingId === story._id
                        ? t('audio.requesting')
                        : audioStatus[story._id] === 'failed'
                          ? t('audio.retryAudio')
                          : t('common.requestAudio')}
                    </Button>
                  </span>
                </Tooltip>
                <Tooltip title={user.canCreateStories ? '' : t('creatorAccess.tooltip')}>
                  <span>
                    <Button
                      size="small" startIcon={<ContentCopyIcon />}
                      onClick={() => handleClone(story)}
                      disabled={!user.canCreateStories || story.generating || cloningId === story._id}
                    >
                      {t('common.clone')}
                    </Button>
                  </span>
                </Tooltip>
                <Button
                  size="small" color="error" startIcon={<DeleteIcon />}
                  onClick={() => setDeleteTarget(story)}
                  sx={{ ml: { xs: 0, sm: 'auto' } }}
                >
                  {t('common.delete')}
                </Button>
              </CardActions>
            </Card>
          ))
        )}
      </Container>

      {/* Delete confirmation */}
      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)}>
        <DialogTitle>{t('common.delete')}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t('myStories.deleteConfirm', { title: deleteTarget?.title.lang1 ?? '' })}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)}>{t('common.cancel')}</Button>
          <Button onClick={handleDelete} color="error" variant="contained">{t('common.delete')}</Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={!!snackbar}
        autoHideDuration={3000}
        onClose={() => setSnackbar('')}
        message={snackbar}
      />
    </Box>
  );
};

export default MyStoriesPage;
