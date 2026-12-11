import { Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import {
  getResourceEventId,
  RESOURCE_CONTENT_UPDATE_EVENTS,
} from '@/hooks/resourceUpdateEvent';
import useApp from '@/hooks/useApp';
import { USER_UPDATED_EVENT } from '@/hooks/userEvents';
import type { Resource } from '@/interface';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import CopilotToggleButton from '@/page/copilot/CopilotToggleButton';
import { NAMESPACE_MEMBERS_REFRESH } from '@/page/resource/mentionCard';
import type { ResourceRevisionSummary } from '@/service/resource';

import {
  setResourceRevisionQuery,
  useResourceHistoryStore,
} from './resourceHistoryStore';
import { resourceRevisionAuthorDisplayName } from './resourceRevisionAuthor';

interface ResourceHistoryPanelProps {
  namespaceId: string;
  resourceId: string;
}

function loadResourceRevisions(namespaceId: string, resourceId: string) {
  return import('@/service/resource').then(({ fetchResourceRevisions }) =>
    fetchResourceRevisions(namespaceId, resourceId)
  );
}

function formatRevisionDate(value: string, language: string) {
  return new Intl.DateTimeFormat(
    language.startsWith('zh') ? 'zh-CN' : 'en-US',
    {
      dateStyle: 'medium',
      timeStyle: 'short',
    }
  ).format(new Date(value));
}

function sameRevisionAuthor(
  left: ResourceRevisionSummary['author'],
  right: ResourceRevisionSummary['author']
) {
  return (
    left?.id === right?.id &&
    left?.username === right?.username &&
    left?.display_name === right?.display_name
  );
}

export default function ResourceHistoryPanel({
  namespaceId,
  resourceId,
}: ResourceHistoryPanelProps) {
  const { t, i18n } = useTranslation();
  const app = useApp();
  const selectRevision = useResourceHistoryStore(state => state.selectRevision);
  const syncRevisionAuthors = useResourceHistoryStore(
    state => state.syncRevisionAuthors
  );
  const clearRevision = useResourceHistoryStore(state => state.clearRevision);
  const selected = useResourceHistoryStore(
    state => state.selections[`${namespaceId}:${resourceId}`]
  );
  const [revisions, setRevisions] = useState<ResourceRevisionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [loadingRevision, setLoadingRevision] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const detailRequest = useRef(0);
  const revisionsRef = useRef<ResourceRevisionSummary[]>([]);
  const revisionsVersionRef = useRef(0);

  useEffect(() => {
    const key = `${namespaceId}:${resourceId}`;
    let selectionVersion =
      useResourceHistoryStore.getState().selectionVersions[key] ?? 0;
    const cancelSelection = () => {
      detailRequest.current += 1;
      setLoadingRevision(null);
    };
    cancelSelection();
    const unsubscribe = useResourceHistoryStore.subscribe(state => {
      const nextSelectionVersion = state.selectionVersions[key] ?? 0;
      if (nextSelectionVersion === selectionVersion) return;
      selectionVersion = nextSelectionVersion;
      cancelSelection();
    });
    return () => {
      detailRequest.current += 1;
      unsubscribe();
    };
  }, [namespaceId, resourceId]);

  useEffect(() => {
    let active = true;
    let requestId = 0;
    let inflightMode: 'full' | 'silent' | null = null;
    let pendingSilent = false;

    const load = (mode: 'full' | 'silent') => {
      if (mode === 'silent' && inflightMode === 'full') {
        pendingSilent = true;
        return;
      }
      const id = ++requestId;
      inflightMode = mode;
      if (mode === 'full') {
        pendingSilent = false;
        setLoading(true);
        setFailed(false);
      }
      loadResourceRevisions(namespaceId, resourceId)
        .then(items => {
          if (!active || id !== requestId) return;
          revisionsRef.current = items;
          revisionsVersionRef.current += 1;
          setRevisions(items);
          syncRevisionAuthors(namespaceId, resourceId, items);
          setFailed(false);
        })
        .catch(() => {
          if (!active || id !== requestId) return;
          if (mode === 'full') setFailed(true);
        })
        .finally(() => {
          if (!active || id !== requestId) return;
          inflightMode = null;
          setLoading(false);
          if (pendingSilent) {
            pendingSilent = false;
            load('silent');
          }
        });
    };

    load('full');

    const handleResourceEvent = (delta: Resource | string) => {
      if (getResourceEventId(delta) !== resourceId) return;
      load('silent');
    };
    const unbind = RESOURCE_CONTENT_UPDATE_EVENTS.map(event =>
      app.on(event, handleResourceEvent)
    );
    const handleMembersRefresh = (changedNamespaceId?: string) => {
      if (changedNamespaceId && changedNamespaceId !== namespaceId) return;
      load('silent');
    };
    const unbindMembers = app.on(
      NAMESPACE_MEMBERS_REFRESH,
      handleMembersRefresh
    );
    const handleUserUpdated = () => load('silent');
    window.addEventListener(USER_UPDATED_EVENT, handleUserUpdated);
    window.addEventListener('focus', handleUserUpdated);

    return () => {
      active = false;
      unbind.forEach(off => off());
      unbindMembers();
      window.removeEventListener(USER_UPDATED_EVENT, handleUserUpdated);
      window.removeEventListener('focus', handleUserUpdated);
    };
  }, [app, namespaceId, reloadKey, resourceId, syncRevisionAuthors]);

  const chooseRevision = async (revisionId: string) => {
    const requestId = ++detailRequest.current;
    const revisionsVersionAtRequest = revisionsVersionRef.current;
    const revisionAtRequest = revisionsRef.current.find(
      item => item.id === revisionId
    );
    const pathname = window.location.pathname;
    if (revisionId === 'current') {
      clearRevision(namespaceId, resourceId);
      setResourceRevisionQuery(null);
      return;
    }
    setLoadingRevision(revisionId);
    try {
      const { fetchResourceRevision } = await import('@/service/resource');
      const revision = await fetchResourceRevision(
        namespaceId,
        resourceId,
        revisionId
      );
      if (
        requestId !== detailRequest.current ||
        pathname !== window.location.pathname
      )
        return;
      const latestRevision =
        revisionsVersionRef.current > revisionsVersionAtRequest
          ? revisionsRef.current.find(item => item.id === revision.id)
          : undefined;
      const latestListAuthorChanged =
        latestRevision &&
        !sameRevisionAuthor(latestRevision.author, revisionAtRequest?.author);
      selectRevision(
        namespaceId,
        resourceId,
        latestRevision && latestListAuthorChanged
          ? { ...revision, author: latestRevision.author }
          : revision
      );
      setResourceRevisionQuery(revisionId);
    } catch {
      // The request interceptor displays the error; keep the preview for retry.
    } finally {
      if (requestId === detailRequest.current) setLoadingRevision(null);
    }
  };

  const retry = () => {
    setReloadKey(key => key + 1);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <header className="flex min-h-12 shrink-0 items-center gap-2 border-b border-border/60 px-3">
        <CopilotToggleButton collapseOnly namespaceId={namespaceId} />
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {t('resource.history.title')}
        </h2>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {loading ? (
          <div className="flex justify-center py-8 text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
          </div>
        ) : failed ? (
          <div className="space-y-3 py-8 text-center text-sm text-muted-foreground">
            <p>{t('resource.history.load_failed')}</p>
            <Button
              trackName="resource_history_retry"
              onClick={retry}
              size="sm"
              variant="outline"
            >
              {t('resource.history.retry')}
            </Button>
          </div>
        ) : revisions.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t('resource.history.empty')}
          </p>
        ) : (
          <div className="space-y-1">
            {revisions.map(revision => {
              const active =
                revision.id === 'current'
                  ? !selected
                  : selected?.id === revision.id;
              const authorName = resourceRevisionAuthorDisplayName(
                revision.author
              );
              return (
                <button
                  className={cn(
                    'flex w-full flex-col items-start gap-1 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-accent',
                    active && 'bg-accent'
                  )}
                  key={revision.id}
                  data-product-value={revision.id}
                  onClick={event => {
                    trackButtonClick('resource_history_select');
                    const handleClick = () => chooseRevision(revision.id);
                    if (typeof handleClick === 'function') {
                      (handleClick as (value?: typeof event) => void)(event);
                    }
                  }}
                  type="button"
                >
                  <span className="flex w-full items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {revision.version !== undefined &&
                        `v${revision.version} · `}
                      {revision.name || t('resource.untitled')}
                    </span>
                    {revision.id === 'current' ? (
                      <span className="text-xs text-muted-foreground">
                        {t('resource.history.current')}
                      </span>
                    ) : loadingRevision === revision.id ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : null}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {formatRevisionDate(revision.created_at, i18n.language)}
                    {authorName ? ` · ${authorName}` : ''}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
