import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { FolderNameDialog } from '@/components/FolderNameDialog';
import { Input } from '@/components/input';
import { usePaywall } from '@/components/paywall/paywallContext';
import { ALLOW_FILE_EXTENSIONS } from '@/const';
import useApp from '@/hooks/useApp';
import useSmartFolderEntitlements from '@/hooks/useSmartFolderEntitlements';
import { type Namespace, ResourceMeta, SpaceType } from '@/interface';
import { deleteResource } from '@/lib/deleteResource';
import { isStorageQuotaError } from '@/lib/paywallErrors';
import { http } from '@/lib/request';
import { requestErrorEventId } from '@/lib/requestErrorEvent';
import { navigateToResource } from '@/page/resource/resourceNavigation';
import type {
  CreateRssFolderPayload,
  RssFolderResponse,
} from '@/page/sidebar/components/rss-folder';
import { CreateRssFolderDialog } from '@/page/sidebar/components/rss-folder/CreateRssFolderDialog';
import { useRssFolderConfig } from '@/page/sidebar/components/rss-folder/useRssFolderConfig';
import {
  CreateSmartFolderRequest,
  getSmartFolderSourceParentId,
  getSmartFolderSourceResourceId,
  isSmartFolderChildResource,
  SmartFolderOwnerScope,
  SmartFolderResponse,
} from '@/page/sidebar/components/smart-folder';
import { CreateSmartFolderDialog } from '@/page/sidebar/components/smart-folder/CreateSmartFolderDialog';
import { SmartFolderTrashConfirmDialog } from '@/page/sidebar/components/smart-folder/SmartFolderTrashConfirmDialog';
import { syncSmartFolderUpdate } from '@/page/sidebar/components/smart-folder/smartFolderUpdate';
import type { ResourceSortOptions } from '@/service/resource';
import {
  fetchChildren,
  fetchResource,
  initializeManualSort,
} from '@/service/resource';
import { updateResourceSortPreference } from '@/service/resourceSortPreference';

import { AddLinkDialog } from './components/AddLinkDialog';
import { BatchCreateDialog } from './components/BatchCreateDialog';
import BatchDeleteDialog from './components/BatchDeleteDialog';
import BatchMoveDialog from './components/BatchMoveDialog';
import { ManualSortConfirmDialog } from './components/ManualSortConfirmDialog';
import ResourceTree from './components/resource-tree';
import { Toolbar } from './components/toolbar';
import {
  applyManualDropAndSync,
  waitForManualDrops,
} from './hooks/batchMoveSync';
import { useBatchOperations } from './hooks/useBatchOperations';
import { useRssFolderQuotaExhausted } from './hooks/useRssFolderQuotaExhausted';
import { useSidebarEvents } from './hooks/useSidebarEvents';
import { useSidebarInit } from './hooks/useSidebarInit';
import {
  fetchChildrenForSidebarRefresh,
  getExpandedNodeIdsForSidebarRefresh,
} from './sidebarBehavior';
import { scrollSidebarResourceIntoView } from './sidebarScroll';
import { TreeNode, useSidebarStore } from './store';
import { isCurrentList } from './store/refreshSortedChildren';
import { getBatchSelectionSummary, getNodeResourceSort } from './store/utils';
import { locateSidebarResource } from './utils';

interface IProps {
  currentNamespace?: Namespace;
  previewResourceId: string | null;
  resourceId: string;
  namespaceId: string;
  onSearchResources: () => void;
}

function scrollToResource(resourceId: string) {
  void scrollSidebarResourceIntoView(resourceId, { behavior: 'smooth' });
}

function isTreeNode(node: TreeNode | undefined): node is TreeNode {
  return !!node;
}

function toResourceMeta(node: TreeNode): ResourceMeta {
  return {
    id: node.id,
    name: node.name,
    parent_id: node.parentId,
    resource_type: node.resourceType,
    has_children: node.hasChildren,
    attrs: node.attrs,
  };
}

function getSiblingResources(
  nodes: Record<string, TreeNode>,
  parentId?: string | null
): ResourceMeta[] {
  const parent = parentId ? nodes[parentId] : undefined;
  if (!parent) {
    return [];
  }

  return parent.children
    .map(childId => nodes[childId])
    .filter(isTreeNode)
    .map(toResourceMeta);
}

function getNodeDepth(nodes: Record<string, TreeNode>, id: string) {
  let depth = 0;
  let parentId = nodes[id]?.parentId;
  const visited = new Set<string>([id]);

  while (parentId && nodes[parentId] && !visited.has(parentId)) {
    depth += 1;
    visited.add(parentId);
    parentId = nodes[parentId].parentId;
  }

  return depth;
}

export function BodyForSidebar(props: IProps) {
  const {
    currentNamespace,
    namespaceId,
    previewResourceId,
    resourceId,
    onSearchResources,
  } = props;
  const app = useApp();
  const { showPaywall } = usePaywall();
  useSidebarInit({ namespaceId, previewResourceId, resourceId });
  useSidebarEvents(namespaceId);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const globalFileInputRef = useRef<HTMLInputElement>(null);
  const [createSmartFolderOpen, setCreateSmartFolderOpen] = useState(false);
  const [defaultSmartFolderOwnerScope, setDefaultSmartFolderOwnerScope] =
    useState<SmartFolderOwnerScope | undefined>();
  const [createRssFolderOpen, setCreateRssFolderOpen] = useState(false);
  const [rssFolderSpaceType, setRssFolderSpaceType] =
    useState<SpaceType>('private');
  const [refreshingResources, setRefreshingResources] = useState(false);
  const sortingSpace = useSidebarStore(s => s.sortingSpace);
  const batch = useBatchOperations({ namespaceId });
  const { data: entitlements } = useSmartFolderEntitlements({ namespaceId });
  const roots = useSidebarStore(state => state.rootIds);
  const nodes = useSidebarStore(state => state.nodes);
  const activeId = useSidebarStore(state => state.activeId);
  const currentUploadTargetId = useSidebarStore(
    s => s.dialogs.currentUploadTargetId
  );
  const createFolderTargetId = useSidebarStore(
    s => s.dialogs.createFolderTargetId
  );
  const createLinkTargetId = useSidebarStore(s => s.dialogs.createLinkTargetId);
  const createRssFolderTargetId = useSidebarStore(
    s => s.dialogs.createRssFolderTargetId
  );
  const editSmartFolderDialog = useSidebarStore(s => s.dialogs.editSmartFolder);
  const editRssFolderDialog = useSidebarStore(s => s.dialogs.editRssFolder);
  const smartFolderTrashDialog = useSidebarStore(
    s => s.dialogs.smartFolderTrash
  );
  const pendingManualDrop = useSidebarStore(s => s.dialogs.pendingManualDrop);
  const pendingManualTarget = pendingManualDrop
    ? nodes[pendingManualDrop.targetId]
    : undefined;
  const pendingManualSpace = pendingManualTarget?.spaceType;
  const pendingManualRoot = pendingManualSpace
    ? nodes[roots[pendingManualSpace]]
    : undefined;
  const pendingManualRecordExists = Boolean(
    pendingManualRoot?.manualSortInitializedAt
  );
  const privateRoot = roots.private ? nodes[roots.private] : undefined;
  const teamspaceRoot = roots.teamspace ? nodes[roots.teamspace] : undefined;
  const hasTeamspace = !!teamspaceRoot?.id;
  const editSmartFolderNode = editSmartFolderDialog.nodeId
    ? nodes[editSmartFolderDialog.nodeId]
    : undefined;
  const editRssFolderNode = editRssFolderDialog.nodeId
    ? nodes[editRssFolderDialog.nodeId]
    : undefined;

  const smartFolderCounts = useMemo(() => {
    const countRootSmartFolders = (rootId: string) => {
      const root = nodes[rootId];
      if (!root) return 0;
      return root.children.filter(
        childId => nodes[childId]?.resourceType === 'smart_folder'
      ).length;
    };

    return {
      privateCount:
        entitlements?.privateUsed ?? countRootSmartFolders(roots.private),
      teamCount:
        entitlements?.teamUsed ?? countRootSmartFolders(roots.teamspace),
    };
  }, [
    entitlements?.privateUsed,
    entitlements?.teamUsed,
    nodes,
    roots.private,
    roots.teamspace,
  ]);
  const batchSelection = useMemo(
    () => getBatchSelectionSummary(nodes, batch.selectedIds),
    [batch.selectedIds, nodes]
  );
  const locateResourceId = previewResourceId || activeId || resourceId;
  const visibleResource = useRef(previewResourceId || resourceId);
  visibleResource.current = previewResourceId || resourceId;
  const canLocateCurrentResource =
    !!locateResourceId && locateResourceId !== 'chat';
  const smartFolderQuotaExhausted = useMemo(() => {
    const privateLimit = entitlements?.privateLimit ?? 1;
    const teamLimit = entitlements?.teamLimit ?? 1;

    return {
      private:
        !!entitlements &&
        privateLimit >= 0 &&
        smartFolderCounts.privateCount >= privateLimit,
      teamspace:
        !!entitlements &&
        teamLimit >= 0 &&
        smartFolderCounts.teamCount >= teamLimit,
    };
  }, [
    entitlements,
    smartFolderCounts.privateCount,
    smartFolderCounts.teamCount,
  ]);
  const { updateRssFolderConfig } = useRssFolderConfig(namespaceId);
  const rssFolderQuotaExhausted = useRssFolderQuotaExhausted(namespaceId);

  const handleCreateSmartFolder = (ownerScope: SmartFolderOwnerScope) => {
    setDefaultSmartFolderOwnerScope(ownerScope);
    setCreateSmartFolderOpen(true);
  };

  const handleCreateRssFolder = (spaceType: SpaceType) => {
    setRssFolderSpaceType(spaceType);
    setCreateRssFolderOpen(true);
  };

  const handleLocateResource = () => {
    if (!canLocateCurrentResource) return;

    // An rss item is an ordinary tree node now, so it needs no locate path of
    // its own; the generic one below reaches it.
    const targetId =
      previewResourceId || useSidebarStore.getState().activeId || resourceId;
    if (!targetId || targetId === 'chat') return;

    const store = useSidebarStore.getState();
    const node = store.nodes[targetId];
    const sourceResourceId = node
      ? getSmartFolderSourceResourceId({
          id: node.id,
          parent_id: node.parentId || '',
          attrs: node.attrs,
        })
      : targetId;
    const sourceParentId =
      node && sourceResourceId !== targetId
        ? getSmartFolderSourceParentId({
            id: node.id,
            parent_id: node.parentId || '',
            attrs: node.attrs,
          })
        : undefined;

    app.fire('scroll_to_resource', sourceResourceId, sourceParentId);
  };

  const refreshSpaceResources = async (spaceType: SpaceType) => {
    const state = useSidebarStore.getState();
    const rootId = state.rootIds[spaceType];
    if (!rootId || state.namespaceId !== namespaceId) return;
    const expandedIds = getExpandedNodeIdsForSidebarRefresh(
      state.nodes,
      state.ui,
      state.rootIds
    ).filter(id => state.nodes[id]?.spaceType === spaceType);
    const selected = locateResourceId && state.nodes[locateResourceId];
    if (
      selected &&
      isSmartFolderChildResource(selected) &&
      selected.spaceType === spaceType &&
      selected.parentId &&
      !expandedIds.includes(selected.parentId)
    )
      expandedIds.push(selected.parentId);
    expandedIds.sort(
      (a, b) => getNodeDepth(state.nodes, a) - getNodeDepth(state.nodes, b)
    );
    for (const id of [rootId, ...expandedIds]) {
      const before = useSidebarStore.getState();
      if (before.rootIds !== state.rootIds) return;
      if (!before.nodes[id]) continue;
      const children = await fetchChildrenForSidebarRefresh(
        namespaceId,
        before.nodes[id],
        before.resourceSorts[spaceType]
      );
      if (isCurrentList(before, useSidebarStore.getState(), id))
        before.refreshChildren(id, children);
    }
  };

  const locateAfterRefresh = async () => {
    const id = locateResourceId;
    const current = () => {
      const state = useSidebarStore.getState();
      return (
        state.rootIds === roots &&
        visibleResource.current === (previewResourceId || resourceId) &&
        (!state.activeId || state.activeId === id)
      );
    };
    if (!id || id === 'chat' || !current()) return;
    if (!useSidebarStore.getState().nodes[id]) {
      if (resourceId && isSmartFolderChildResource(nodes[id]))
        app.fire('scroll_to_resource', resourceId, undefined, 'instant');
      return;
    }
    await locateSidebarResource(id, { shouldApply: current });
  };

  const handleRefreshSidebarResources = async () => {
    if (refreshingResources || sortingSpace) return;
    setRefreshingResources(true);
    try {
      await waitForManualDrops();
      if (useSidebarStore.getState().rootIds !== roots) return;
      await Promise.all([
        refreshSpaceResources('private'),
        refreshSpaceResources('teamspace'),
      ]);
      await locateAfterRefresh();
    } catch {
      // request.ts handles backend error toasts.
    } finally {
      setRefreshingResources(false);
    }
  };

  const handleResourceSortChange = async (
    spaceType: SpaceType,
    sort: ResourceSortOptions,
    confirmation?: {
      drop: NonNullable<typeof pendingManualDrop>;
      overwrite: boolean;
    }
  ) => {
    const store = useSidebarStore.getState();
    const sourceSort = store.resourceSorts[spaceType];
    const rootId = store.rootIds[spaceType];
    if (!rootId || store.sortingSpace || refreshingResources) return;
    const current = () => useSidebarStore.getState().rootIds === store.rootIds;
    useSidebarStore.setState({ sortingSpace: spaceType });
    try {
      await waitForManualDrops();
      if (!current()) return;
      if (
        sort.sort_by !== sourceSort.sort_by ||
        sort.sort_order !== sourceSort.sort_order
      ) {
        if (sort.sort_by === 'manual') {
          const result = await initializeManualSort(
            namespaceId,
            rootId,
            sourceSort,
            confirmation?.overwrite
          );
          if (!current()) return;
          store.patch(rootId, {
            manualSortInitializedAt: result.initialized_at,
          });
        }
        await updateResourceSortPreference(namespaceId, spaceType, sort);
        if (!current()) return;
        store.setResourceSort(spaceType, sort);
      }
      await refreshSpaceResources(spaceType);
      if (!current()) return;
      if (!confirmation) {
        await locateAfterRefresh();
      } else if (
        useSidebarStore.getState().dialogs.pendingManualDrop ===
        confirmation.drop
      ) {
        await applyManualDropAndSync(confirmation.drop, app, () => {
          toast.error(t('sidebar.sort.sync_failed'), {
            position: 'bottom-right',
          });
        });
        if (current()) store.setPendingManualDrop(null);
      }
    } catch {
      // Keep the saved preference so a retry only reloads the lists.
    } finally {
      if (current()) useSidebarStore.setState({ sortingSpace: null });
    }
  };

  const handleConfirmManualSort = async (overwrite = true) => {
    if (!pendingManualDrop || !pendingManualSpace) return;
    return handleResourceSortChange(
      pendingManualSpace,
      { sort_by: 'manual', sort_order: 'asc' },
      { drop: pendingManualDrop, overwrite }
    );
  };

  const handleConfirmCreateSmartFolder = (
    payload: CreateSmartFolderRequest
  ): Promise<void> => {
    const ownerScope: SmartFolderOwnerScope = payload.owner_scope;
    const targetRoot = ownerScope === 'teamspace' ? teamspaceRoot : privateRoot;

    return http
      .post<SmartFolderResponse>(`/namespaces/${namespaceId}/smart-folders`, {
        ...payload,
        parent_id: targetRoot?.id,
      })
      .then(response => {
        const store = useSidebarStore.getState();
        return store.restore(response.resource).then(id => {
          const parentId = response.resource.parent_id;
          if (parentId) {
            return fetchChildren(
              namespaceId,
              parentId,
              getNodeResourceSort(useSidebarStore.getState(), parentId)
            ).then(children => {
              store.refreshChildren(parentId, children);
              return store
                .expandPathTo(id, { expandTarget: true })
                .then(() => id);
            });
          }
          return store.expandPathTo(id, { expandTarget: true }).then(() => id);
        });
      })
      .then(id => {
        useSidebarStore.getState().activate(id);
        navigateToResource(navigate, `/${namespaceId}/${id}`, {
          state: { fromSidebar: true },
        });
        window.setTimeout(() => {
          scrollToResource(id);
        }, 0);
        useSidebarStore.getState().refetchSmartFolderEntitlements();
        toast.success(t('smart_folder.create.success'));
      });
  };

  const createRssFolderAt = (
    payload: CreateRssFolderPayload,
    parentId: string | undefined
  ): Promise<void> => {
    return http
      .post<RssFolderResponse>(
        `/namespaces/${namespaceId}/rss-folders`,
        {
          ...payload,
          parent_id: parentId,
        },
        { muteCodes: ['rss_feed_invalid'] }
      )
      .then((response: RssFolderResponse) => {
        const store = useSidebarStore.getState();
        return store.restore(response.resource).then(id => {
          const parentId = response.resource.parent_id;
          if (parentId) {
            return fetchChildren(
              namespaceId,
              parentId,
              getNodeResourceSort(useSidebarStore.getState(), parentId)
            ).then(children => {
              store.refreshChildren(parentId, children);
              return store.expandPathTo(id).then(() => id);
            });
          }
          return store.expandPathTo(id).then(() => id);
        });
      })
      .then(id => {
        useSidebarStore.getState().activate(id);
        navigateToResource(navigate, `/${namespaceId}/${id}`, {
          state: { fromSidebar: true },
        });
        window.setTimeout(() => {
          scrollToResource(id);
        }, 0);
        useSidebarStore.getState().refetchRssFolderLimits();
        toast.success(t('rss_folder.create.success'));
      });
  };

  const handleConfirmCreateRssFolder = (
    payload: CreateRssFolderPayload
  ): Promise<void> => {
    const targetRoot =
      rssFolderSpaceType === 'teamspace' ? teamspaceRoot : privateRoot;

    return createRssFolderAt(payload, targetRoot?.id);
  };

  const handleConfirmCreateRssFolderInNode = (
    payload: CreateRssFolderPayload
  ): Promise<void> => {
    return createRssFolderAt(payload, createRssFolderTargetId ?? undefined);
  };

  const handleUpdateRssFolder = (
    payload: CreateRssFolderPayload
  ): Promise<void> => {
    const nodeId = editRssFolderDialog.nodeId;
    if (!nodeId) {
      return Promise.reject();
    }

    return updateRssFolderConfig(nodeId, payload);
  };

  const handleUpdateSmartFolder = (
    payload: CreateSmartFolderRequest
  ): Promise<void> => {
    const nodeId = editSmartFolderDialog.nodeId;
    const node = nodeId ? nodes[nodeId] : undefined;
    if (!nodeId || !node) {
      return Promise.reject();
    }

    return http
      .patch(
        `/namespaces/${namespaceId}/smart-folders/${nodeId}/config`,
        payload
      )
      .then((response: SmartFolderResponse) => {
        const store = useSidebarStore.getState();
        const { movedParentId } = syncSmartFolderUpdate({
          app,
          store,
          nodeId,
          nodeParentId: node.parentId,
          payload,
          response,
        });
        toast.success(t('smart_folder.edit.success'));

        if (!movedParentId) {
          return;
        }

        return fetchChildren(
          namespaceId,
          movedParentId,
          getNodeResourceSort(useSidebarStore.getState(), movedParentId)
        ).then(children => {
          store.refreshChildren(movedParentId, children);
          return store.expandPathTo(nodeId, { expandTarget: true }).then(() => {
            store.activate(nodeId);
            window.setTimeout(() => {
              scrollToResource(nodeId);
            }, 0);
          });
        });
      });
  };

  const handleConfirmSmartFolderDelete = () => {
    const nodeId = smartFolderTrashDialog.nodeId;
    const node = nodeId ? nodes[nodeId] : undefined;
    if (!nodeId) {
      return;
    }

    useSidebarStore.getState().closeSmartFolderTrashDialog();
    deleteResource({
      id: nodeId,
      parentId: node?.parentId ?? null,
      namespaceId,
      app,
      resourceType: node?.resourceType,
    }).catch(() => {
      // request.ts handles backend error toasts.
    });
  };

  const handleGlobalFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || !currentUploadTargetId) return;

    if (currentNamespace?.expired) {
      showPaywall('namespace_expired', {
        namespaceId,
        tier: currentNamespace.tier,
        isOwner: currentNamespace.is_owner,
        trigger: 'sidebar_upload',
      });
      e.target.value = '';
      return;
    }

    try {
      const id = await useSidebarStore
        .getState()
        .uploadFiles(currentUploadTargetId, files);
      navigateToResource(navigate, `/${namespaceId}/${id}`, {
        state: { fromSidebar: true },
      });
      await locateSidebarResource(id);
      toast.success(t('upload.success', { count: files.length }));
    } catch (err) {
      if (isStorageQuotaError(err)) {
        showPaywall(
          currentNamespace?.expired ? 'namespace_expired' : 'storage_limit',
          {
            namespaceId,
            tier: currentNamespace?.tier,
            isOwner: currentNamespace?.is_owner,
            trigger: 'sidebar_upload',
            parentEventId: requestErrorEventId(err),
          }
        );
        return;
      }
      const message =
        err instanceof Error
          ? err.message
          : typeof err === 'string'
            ? err
            : t('upload.failed');
      toast.error(message, { position: 'bottom-right' });
    } finally {
      if (globalFileInputRef.current) {
        globalFileInputRef.current.value = '';
      }
    }
  };

  return (
    <React.Fragment>
      <Toolbar
        selectionMode={batch.selectionMode}
        onDeselectAll={batch.deselectAll}
        onBatchDelete={batch.openDeleteDialog}
        onBatchMove={batch.openMoveDialog}
        onBatchCreate={batch.openCreateDialog}
        onAddToChat={batch.addSelectedToChat}
        toggleSelectionMode={batch.toggleSelectionMode}
        onLocateResource={handleLocateResource}
        locateResourceDisabled={!canLocateCurrentResource}
        onRefreshResources={handleRefreshSidebarResources}
        refreshingResources={refreshingResources || !!sortingSpace}
        onSearchResources={onSearchResources}
      />
      <ResourceTree
        namespaceId={namespaceId}
        hasTeamspace={hasTeamspace}
        currentNamespace={currentNamespace}
        onBatchDelete={batch.openDeleteDialog}
        onBatchMove={batch.openMoveDialog}
        onBatchCreate={batch.openCreateDialog}
        onAddToChat={batch.addSelectedToChat}
        onCreateSmartFolder={handleCreateSmartFolder}
        onCreateRssFolder={handleCreateRssFolder}
        smartFolderQuotaExhausted={smartFolderQuotaExhausted}
        rssFolderQuotaExhausted={rssFolderQuotaExhausted}
        sortingSpace={sortingSpace}
        onResourceSortChange={handleResourceSortChange}
      />
      <ManualSortConfirmDialog
        open={!!pendingManualDrop}
        loading={!!sortingSpace}
        hasExistingManualSort={pendingManualRecordExists}
        onCancel={() => useSidebarStore.getState().setPendingManualDrop(null)}
        onConfirm={() => handleConfirmManualSort(pendingManualRecordExists)}
        spaceName={
          pendingManualSpace === 'teamspace'
            ? t('sidebar.sort.teamspace')
            : t('sidebar.sort.private')
        }
      />
      <CreateSmartFolderDialog
        open={createSmartFolderOpen}
        onOpenChange={open => {
          setCreateSmartFolderOpen(open);
          if (!open) {
            setDefaultSmartFolderOwnerScope(undefined);
          }
        }}
        onConfirm={handleConfirmCreateSmartFolder}
        defaultOwnerScope={defaultSmartFolderOwnerScope}
        hasTeamspace={hasTeamspace}
        currentNamespace={currentNamespace}
        privateSmartFolderCount={smartFolderCounts.privateCount}
        teamSmartFolderCount={smartFolderCounts.teamCount}
        siblingResourcesByScope={{
          private: privateRoot?.children
            .map(childId => nodes[childId])
            .filter(isTreeNode)
            .map(toResourceMeta),
          teamspace: teamspaceRoot?.children
            .map(childId => nodes[childId])
            .filter(isTreeNode)
            .map(toResourceMeta),
        }}
      />
      <CreateSmartFolderDialog
        open={editSmartFolderDialog.open}
        currentResourceId={editSmartFolderDialog.nodeId || undefined}
        initialValue={editSmartFolderDialog.initialValue}
        title={t('smart_folder.edit.title')}
        confirmText={t('smart_folder.edit.submit')}
        hasTeamspace={hasTeamspace}
        currentNamespace={currentNamespace}
        siblingResources={getSiblingResources(
          nodes,
          editSmartFolderNode?.parentId
        )}
        onOpenChange={open => {
          if (!open) {
            useSidebarStore.getState().closeEditSmartFolderDialog();
          }
        }}
        onConfirm={handleUpdateSmartFolder}
      />
      <CreateRssFolderDialog
        open={createRssFolderOpen}
        onOpenChange={setCreateRssFolderOpen}
        onConfirm={handleConfirmCreateRssFolder}
        currentNamespace={currentNamespace}
        siblingResources={getSiblingResources(
          nodes,
          rssFolderSpaceType === 'teamspace'
            ? teamspaceRoot?.id
            : privateRoot?.id
        )}
      />
      <CreateRssFolderDialog
        open={!!createRssFolderTargetId}
        onOpenChange={open => {
          if (!open) {
            useSidebarStore.getState().closeCreateRssFolderDialog();
          }
        }}
        onConfirm={handleConfirmCreateRssFolderInNode}
        currentNamespace={currentNamespace}
        siblingResources={getSiblingResources(
          nodes,
          createRssFolderTargetId ?? undefined
        )}
      />
      <CreateRssFolderDialog
        open={editRssFolderDialog.open}
        currentResourceId={editRssFolderDialog.nodeId || undefined}
        initialValue={editRssFolderDialog.initialValue}
        title={t('rss_folder.edit.title')}
        confirmText={t('rss_folder.edit.submit')}
        currentNamespace={currentNamespace}
        siblingResources={getSiblingResources(
          nodes,
          editRssFolderNode?.parentId
        )}
        onOpenChange={open => {
          if (!open) {
            useSidebarStore.getState().closeEditRssFolderDialog();
          }
        }}
        onConfirm={handleUpdateRssFolder}
      />
      <SmartFolderTrashConfirmDialog
        resourceId={smartFolderTrashDialog.nodeId}
        open={smartFolderTrashDialog.open}
        retentionDays={entitlements?.trashRetentionDays}
        onOpenChange={open => {
          if (!open) {
            useSidebarStore.getState().closeSmartFolderTrashDialog();
          }
        }}
        onConfirm={handleConfirmSmartFolderDelete}
      />
      <FolderNameDialog
        cancelTrackName="sidebar_folder_cancel"
        confirmTrackName="sidebar_folder_create"
        open={!!createFolderTargetId}
        onOpenChange={open => {
          if (!open) {
            useSidebarStore.getState().closeCreateFolderDialog();
          }
        }}
        onConfirm={async folderName => {
          if (!createFolderTargetId) {
            return;
          }
          const store = useSidebarStore.getState();
          const id = await store.create(
            createFolderTargetId,
            'folder',
            folderName
          );
          store.activate(id);
          store.closeCreateFolderDialog();
          navigateToResource(navigate, `/${namespaceId}/${id}`, {
            state: { fromSidebar: true },
          });
          await locateSidebarResource(id);
        }}
      />
      <AddLinkDialog
        parentId={createLinkTargetId}
        open={!!createLinkTargetId}
        onOpenChange={open => {
          if (!open) {
            useSidebarStore.getState().closeCreateLinkDialog();
          }
        }}
        onConfirm={async url => {
          if (!createLinkTargetId) {
            return;
          }
          const response = await http.post<{
            resource_id?: string;
            resourceId?: string;
          }>(`/namespaces/${namespaceId}/wizard/collect/url`, {
            url,
            parentId: createLinkTargetId,
          });
          const resourceId = response.resource_id || response.resourceId;
          if (!resourceId) {
            throw new Error('missing resource');
          }
          const resource = await fetchResource(namespaceId, resourceId);
          const store = useSidebarStore.getState();
          await store.restore({
            ...resource,
            name: resource.name?.trim() || url,
          });
          store.closeCreateLinkDialog();
          navigateToResource(navigate, `/${namespaceId}/${resourceId}`, {
            state: { fromSidebar: true },
          });
          await locateSidebarResource(resourceId);
        }}
      />
      <BatchCreateDialog
        open={batch.createDialogOpen}
        namespaceId={namespaceId}
        defaultTargetId={batch.defaultTargetId}
        selectedIds={batch.selectedIds}
        onOpenChange={open => {
          if (!open) {
            batch.closeCreateDialog();
          }
        }}
        onConfirm={batch.confirmCreate}
      />
      <BatchDeleteDialog
        open={batch.deleteDialogOpen}
        selection={batchSelection}
        namespaceId={namespaceId}
        loading={batch.isProcessing}
        onConfirm={batch.confirmDelete}
        onCancel={batch.closeDeleteDialog}
      />
      <BatchMoveDialog
        open={batch.moveDialogOpen}
        selectedIds={batch.selectedIds}
        selectedCount={batch.selectedCount}
        namespaceId={namespaceId}
        loading={batch.isProcessing}
        onConfirm={batch.confirmMove}
        onCancel={batch.closeMoveDialog}
      />
      <Input
        multiple
        type="file"
        className="hidden"
        ref={globalFileInputRef}
        id="global-sidebar-file-input"
        accept={ALLOW_FILE_EXTENSIONS}
        onChange={handleGlobalFileUpload}
      />
    </React.Fragment>
  );
}
