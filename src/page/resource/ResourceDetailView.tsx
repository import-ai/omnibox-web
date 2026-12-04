import {
  type CSSProperties,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { ResourceTasksProvider } from '@/components/attributes/resource-tasks/ResourceTasksContext';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Separator } from '@/components/ui/Separator';
import { SidebarInset, useSidebar } from '@/components/ui/Sidebar';
import type { IUseResource } from '@/hooks/userResource';
import useWide from '@/hooks/useWide';
import { useBehaviorSurface } from '@/lib/behaviorTracking';
import { cn } from '@/lib/utils';
import {
  getCopilotWorkspace,
  useCopilotStore,
} from '@/page/copilot/copilotStore';
import { COPILOT_PANEL_TRANSITION_MS } from '@/page/copilot/useCopilotPanelLayout';
import { SCROLL_TO_BOTTOM_EVENT } from '@/page/resource/scrollToBottom';
import { useResourceBodyDragAutoScroll } from '@/page/resource/useResourceBodyDragAutoScroll';
import {
  isFolderLikeResourceType,
  resourcePaneColumnClassName,
  shouldUseFullWidthResourcePane,
  useResourcePaneLayout,
} from '@/page/resource/useResourcePaneLayout';

import {
  ResourceCommentsProvider,
  useResourceCommentsPanel,
} from './comments/ResourceCommentsContext';
import Header from './header';
import {
  setResourceRevisionQuery,
  supportsResourceHistory,
  useResourceHistoryStore,
} from './history/resourceHistoryStore';
import { useQualifiedResourceRead } from './useQualifiedResourceRead';
import Wrapper from './Wrapper';

interface ResourceDetailViewProps extends IUseResource {
  error?: boolean;
  flush?: boolean;
  citationPreview?: boolean;
  scrollToLine?: number;
}

/** Shared visual shell for routed resources and in-place Copilot previews. */
function ResourceDetailContent({
  error = false,
  flush = false,
  citationPreview = false,
  ...resourceProps
}: ResourceDetailViewProps) {
  const { t } = useTranslation();
  const { wide, onWide } = useWide();
  const { open, width: sidebarWidth } = useSidebar();
  const {
    app,
    editPage,
    forbidden,
    loading,
    namespaceId,
    notFound,
    resource,
    resourceId,
  } = resourceProps;
  const resourceMatchesTarget = resource?.id === resourceId;
  const currentResource = resourceMatchesTarget ? resource : null;

  const revisionId = new URLSearchParams(window.location.search).get(
    'revision'
  );
  const selectedRevision = useResourceHistoryStore(
    state => state.selections[`${namespaceId}:${resourceId}`]
  );
  const selectRevision = useResourceHistoryStore(state => state.selectRevision);
  const clearRevision = useResourceHistoryStore(state => state.clearRevision);
  const showHome = useCopilotStore(state => state.showHome);
  const showResourceHistory = useCopilotStore(
    state => state.showResourceHistory
  );
  const copilotWorkspace = useCopilotStore(state =>
    getCopilotWorkspace(state, namespaceId)
  );
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    if (!revisionId || selectedRevision || !currentResource) return;
    let active = true;
    import('@/service/resource')
      .then(({ fetchResourceRevision }) =>
        fetchResourceRevision(namespaceId, resourceId, revisionId)
      )
      .then(revision => {
        if (active) selectRevision(namespaceId, resourceId, revision);
      })
      .catch(() => {
        if (active) {
          setResourceRevisionQuery(null);
        }
      });
    return () => {
      active = false;
    };
  }, [
    currentResource,
    namespaceId,
    resourceId,
    revisionId,
    selectRevision,
    selectedRevision,
  ]);

  const historicalResource =
    currentResource &&
    selectedRevision &&
    selectedRevision.resource_id === currentResource.id
      ? {
          ...currentResource,
          name: selectedRevision.name,
          content: selectedRevision.content,
          content_hash: selectedRevision.content_hash,
          updated_at: selectedRevision.created_at,
          read_only: true,
        }
      : currentResource;
  const isHistorical = Boolean(
    currentResource && selectedRevision?.resource_id === currentResource.id
  );
  const currentResourceProps = {
    ...resourceProps,
    loading:
      loading ||
      (!!resourceId &&
        !resourceMatchesTarget &&
        !error &&
        !forbidden &&
        !notFound),
    resource: historicalResource,
    isHistorical,
  };
  const copilotOpen = copilotWorkspace.open;
  const [copilotLayoutOpen, setCopilotLayoutOpen] = useState(copilotOpen);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  useBehaviorSurface({
    scope: editPage ? 'editor' : 'resource',
    target: 'resource_detail',
    elementRef: scrollContainerRef,
    active: !!currentResource && !loading && !forbidden && !notFound,
    reading:
      !editPage &&
      !!currentResource &&
      !['folder', 'rss_folder', 'smart_folder'].includes(
        currentResource.resource_type
      ),
    props: {
      resource_id: resourceId,
      resource_type: currentResource?.resource_type,
    },
  });
  const commentsPanel = useResourceCommentsPanel();
  const commentsPanelOpen = commentsPanel?.panelOpen ?? false;
  useBehaviorSurface({
    scope: 'surface',
    target: 'annotation_comments',
    active:
      commentsPanelOpen &&
      !!currentResource &&
      !loading &&
      !forbidden &&
      !notFound,
    commentAction: 'annotation_comment',
    props: { resource_id: resourceId },
  });
  const closeCommentsPanel = commentsPanel?.setPanelOpen;
  const isFolderResource = isFolderLikeResourceType(
    currentResource?.resource_type
  );
  useQualifiedResourceRead(
    scrollContainerRef,
    resourceId,
    currentResource &&
      !citationPreview &&
      !editPage &&
      !loading &&
      !error &&
      !forbidden &&
      !notFound &&
      !isFolderResource &&
      currentResource.current_permission !== 'no_access'
      ? currentResource.resource_type
      : undefined
  );
  const useFullWidth = shouldUseFullWidthResourcePane(
    currentResource?.resource_type
  );
  const onNearBottom = useCallback(() => {
    if (!namespaceId || !resourceId) return;
    app.fireNow(SCROLL_TO_BOTTOM_EVENT, { namespaceId, resourceId });
  }, [app, namespaceId, resourceId]);
  const { large, compactResourcePane } = useResourcePaneLayout(
    scrollContainerRef,
    { onNearBottom }
  );

  useResourceBodyDragAutoScroll(scrollContainerRef, useFullWidth && editPage);

  useEffect(() => {
    if (
      loading ||
      !resourceMatchesTarget ||
      !copilotWorkspace.open ||
      copilotWorkspace.view !== 'resource_history' ||
      copilotWorkspace.resourceHistoryResourceId === resourceId
    ) {
      return;
    }
    setResourceRevisionQuery(null);
    if (
      supportsResourceHistory(currentResource?.resource_type) &&
      !currentResource?.read_only &&
      !editPage
    ) {
      showResourceHistory(namespaceId, resourceId);
    } else {
      showHome(namespaceId);
    }
  }, [
    currentResource,
    editPage,
    loading,
    namespaceId,
    resourceId,
    copilotWorkspace,
    resourceMatchesTarget,
    showHome,
    showResourceHistory,
  ]);

  useEffect(() => {
    if (isFolderResource && commentsPanelOpen && closeCommentsPanel) {
      closeCommentsPanel(false);
    }
  }, [closeCommentsPanel, commentsPanelOpen, isFolderResource]);

  useEffect(() => {
    if (copilotOpen) {
      setCopilotLayoutOpen(true);
      return;
    }
    const timer = window.setTimeout(
      () => setCopilotLayoutOpen(false),
      COPILOT_PANEL_TRANSITION_MS
    );
    return () => window.clearTimeout(timer);
  }, [copilotOpen]);

  const flushLayout = flush || copilotLayoutOpen;

  return (
    <ResourceTasksProvider
      namespaceId={namespaceId}
      resourceId={currentResource?.id ?? resourceId}
      resourceType={currentResource?.resource_type}
      onResource={currentResourceProps.onResource}
    >
      <SidebarInset
        data-resource-id={resourceId}
        data-product-surface={
          citationPreview
            ? forbidden
              ? 'resource_access_denied_page'
              : notFound
                ? 'resource_not_found_page'
                : 'resource_detail_page'
            : undefined
        }
        className={cn(
          'h-full min-h-0 min-w-0 overflow-hidden rounded-[16px] bg-background md:h-[calc(100svh-16px)]',
          compactResourcePane && 'resource-detail-view--compact',
          flushLayout ? 'm-0 md:h-full' : 'm-[8px]'
        )}
        style={
          {
            '--resource-toc-left': `${(open ? sidebarWidth : 0) + 16}px`,
          } as CSSProperties
        }
      >
        <Header
          {...currentResourceProps}
          onRestore={
            isHistorical &&
            (currentResource?.current_permission === 'can_edit' ||
              currentResource?.current_permission === 'full_access' ||
              !currentResource?.current_permission)
              ? () => setRestoreOpen(true)
              : undefined
          }
          onViewCurrent={() => {
            clearRevision(namespaceId, resourceId);
            setResourceRevisionQuery(null);
          }}
          onWide={onWide}
          restoring={restoring}
          wide={wide}
        />
        <Separator className="bg-border" />
        <div
          className={cn(
            'no-scrollbar flex min-w-0 flex-1 justify-center overflow-x-hidden overflow-y-auto p-4',
            // Wide mode needs the default left padding so body clears the TOC rail.
            editPage && !wide && 'pl-2'
          )}
          data-business-resource={
            !citationPreview &&
            currentResource &&
            !loading &&
            !error &&
            !forbidden &&
            !notFound &&
            currentResource.current_permission !== 'no_access'
              ? currentResource.id
              : undefined
          }
          data-resource-scroll
          ref={scrollContainerRef}
        >
          <div
            className={cn(
              'flex w-full min-w-0 max-w-full flex-col',
              resourcePaneColumnClassName({
                wide,
                useFullWidth,
                sidebarOpen: open,
                large,
              })
            )}
            style={!wide && useFullWidth ? { maxWidth: '100%' } : undefined}
          >
            <Wrapper
              {...currentResourceProps}
              error={error}
              showToc={!compactResourcePane}
              wide={wide}
            />
          </div>
        </div>
      </SidebarInset>
      <ConfirmDialog
        dialogAnalytics={{
          'data-product-dialog': 'resource_version_restore_dialog',
          'data-dialog-params': JSON.stringify({
            resource_id: resourceId,
            revision_id: selectedRevision?.id,
          }),
        }}
        open={restoreOpen}
        title={t('resource.history.restore_title')}
        description={t('resource.history.restore_description')}
        confirmText={t('resource.history.restore_confirm')}
        cancelText={t('resource.history.restore_cancel')}
        loading={restoring}
        cancelTrackName="resource_history_cancel"
        confirmTrackName="resource_history_confirm"
        onOpenChange={setRestoreOpen}
        onConfirm={async () => {
          if (!selectedRevision) return;
          setRestoring(true);
          try {
            const { restoreResourceRevision } =
              await import('@/service/resource');
            const updated = await restoreResourceRevision(
              namespaceId,
              resourceId,
              selectedRevision.id
            );
            resourceProps.onResource(updated);
            resourceProps.app.fire('update_resource', updated);
            clearRevision(namespaceId, resourceId);
            setResourceRevisionQuery(null);
            setRestoreOpen(false);
          } catch {
            toast.error(t('resource.history.restore_failed'));
          } finally {
            setRestoring(false);
          }
        }}
      />
    </ResourceTasksProvider>
  );
}

export default function ResourceDetailView(props: ResourceDetailViewProps) {
  const commentsPanel = useResourceCommentsPanel();
  if (commentsPanel) {
    return <ResourceDetailContent {...props} />;
  }
  return (
    <ResourceCommentsProvider
      key={`${props.namespaceId}:${props.resourceId}`}
      namespaceId={props.namespaceId}
    >
      <ResourceDetailContent {...props} />
    </ResourceCommentsProvider>
  );
}
