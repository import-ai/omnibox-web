import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { usePaywall } from '@/components/paywall/paywallContext';
import { useSidebar } from '@/components/ui/Sidebar';
import useApp from '@/hooks/useApp';
import { useIsMobile } from '@/hooks/useMobile';
import type { Namespace, Resource } from '@/interface';
import { addToChatContext, openCopilotForChatContext } from '@/lib/chatBridge';
import { deleteResource } from '@/lib/deleteResource';
import { isStorageQuotaError } from '@/lib/paywallErrors';
import { http } from '@/lib/request';
import { newFileEditorLocationState } from '@/page/resource/editor/focusNewFileTitle';
import { navigateToResource } from '@/page/resource/resourceNavigation';
import { useRssFolderConfig } from '@/page/sidebar/components/rss-folder/useRssFolderConfig';
import {
  getSmartFolderSourceParentId,
  getSmartFolderSourceResourceId,
  isSmartFolderChildResource,
  SmartFolderResponse,
} from '@/page/sidebar/components/smart-folder';
import { useNode, useSidebarStore } from '@/page/sidebar/store';
import type { TreeNode } from '@/page/sidebar/store/types';
import { isManagedChildrenNode } from '@/page/sidebar/store/utils';
import {
  locateSidebarResource,
  triggerGlobalFileUpload,
} from '@/page/sidebar/utils';

import { captureSidebarLocation } from '../sidebarLocation';
import { getCurrentResourceId, syncSingleMoveResult } from './batchMoveSync';
import { useExpiredNamespaceGate } from './useExpiredNamespaceGate';

export interface UseNodeActionsReturn {
  node: ReturnType<typeof useNode>;

  moveTo: boolean;
  setMoveTo: (v: boolean) => void;
  folderEditOpen: boolean;
  setFolderEditOpen: (open: boolean) => void;

  handleCreateFile: () => void;
  /** Opens the create-folder dialog */
  handleCreateFolderWithDialog: () => void;
  /** Opens the add-link dialog under this node */
  handleCreateLinkWithDialog: () => void;
  /** Opens the create-subscription-folder dialog under this node */
  handleCreateRssFolder: (quotaExhausted?: boolean) => void;
  handleEdit: () => void;
  handleRenameFolder: (name: string) => Promise<void>;
  handleLocateSource: () => void;
  handleUpload: () => void;
  handleDelete: () => void;
  handleMoveTo: () => void;
  handleMoveFinished: (resourceIds: string[], targetId: string) => void;
  handleAddToChat: () => void;
  handleAddAllToChat: () => void;
}

function getNodeResource(
  node: TreeNode
): Pick<
  Resource,
  | 'id'
  | 'name'
  | 'parent_id'
  | 'resource_type'
  | 'space_type'
  | 'has_children'
  | 'attrs'
> {
  return {
    id: node.id,
    name: node.name,
    parent_id: node.parentId || '',
    resource_type: node.resourceType,
    space_type: node.spaceType,
    has_children: node.hasChildren,
    attrs: node.attrs,
  };
}

export function useNodeActions(
  nodeId: string,
  namespaceId: string,
  currentNamespace?: Namespace
): UseNodeActionsReturn {
  const app = useApp();
  const { showPaywall } = usePaywall();
  const blockExpired = useExpiredNamespaceGate(namespaceId, currentNamespace);
  const { t } = useTranslation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { setOpenMobile } = useSidebar();
  const node = useNode(nodeId);
  const loc = useLocation();

  const [moveTo, setMoveTo] = useState(false);
  const [folderEditOpen, setFolderEditOpen] = useState(false);
  const { loadRssFolderConfig } = useRssFolderConfig(namespaceId);
  const isSmartFolderChild = node ? isSmartFolderChildResource(node) : false;
  const canModifyNode =
    (node?.currentPermission || 'full_access') === 'can_edit' ||
    (node?.currentPermission || 'full_access') === 'full_access';
  const sourceResourceId = node
    ? getSmartFolderSourceResourceId(getNodeResource(node))
    : nodeId;
  const sourceParentId = node
    ? getSmartFolderSourceParentId(getNodeResource(node))
    : undefined;

  const hasManagedChildren = isManagedChildrenNode(node);

  const handleCreateFile = () => {
    if (hasManagedChildren || isSmartFolderChild) {
      return;
    }

    if (blockExpired('sidebar_file_create')) return;

    useSidebarStore
      .getState()
      .create(nodeId, 'doc', undefined, {
        muteCodes: ['storage_quota_exceeded'],
      })
      .then(async id => {
        navigateToResource(navigate, `/${namespaceId}/${id}/edit`, {
          state: newFileEditorLocationState(),
        });
        await locateSidebarResource(id);
        if (isMobile) setOpenMobile(false);
      })
      .catch(error => {
        if (!isStorageQuotaError(error)) return;
        showPaywall(
          currentNamespace?.expired ? 'namespace_expired' : 'storage_limit',
          {
            namespaceId,
            tier: currentNamespace?.tier,
            isOwner: currentNamespace?.is_owner,
            trigger: 'sidebar_file_create',
          }
        );
      });
  };

  const handleCreateFolderWithDialog = () => {
    if (hasManagedChildren || isSmartFolderChild) {
      return;
    }

    if (blockExpired('sidebar_folder_create')) return;

    useSidebarStore.getState().openCreateFolderDialog(nodeId);
  };

  const handleCreateLinkWithDialog = () => {
    if (hasManagedChildren || isSmartFolderChild) {
      return;
    }

    if (blockExpired('sidebar_link_open')) return;

    useSidebarStore.getState().openCreateLinkDialog(nodeId);
  };

  const handleCreateRssFolder = (quotaExhausted = false) => {
    if (hasManagedChildren || isSmartFolderChild) {
      return;
    }

    if (blockExpired('sidebar_rss_folder_create')) return;
    if (quotaExhausted) {
      showPaywall('rss_folder_limit', {
        namespaceId,
        tier: currentNamespace?.tier,
        isOwner: currentNamespace?.is_owner,
        trigger: 'sidebar_rss_folder_create',
      });
      return;
    }

    useSidebarStore.getState().openCreateRssFolderDialog(nodeId);
  };

  const handleEdit = () => {
    if (node?.resourceType === 'folder') {
      setFolderEditOpen(true);
      return;
    }

    if (node?.resourceType === 'smart_folder') {
      if (!canModifyNode) {
        toast.error(t('permission.edit_required'));
        return;
      }
      http
        .get(`/namespaces/${namespaceId}/smart-folders/${nodeId}/config`)
        .then((response: SmartFolderResponse) => {
          useSidebarStore.getState().openEditSmartFolderDialog(nodeId, {
            name: response.resource.name || '',
            ownerScope: response.owner_scope || 'private',
            rootScope: response.root_scope || 'private',
            matchMode: response.match_mode || 'all',
            conditions: response.conditions || [],
          });
        });
      return;
    }

    if (node?.resourceType === 'rss_folder') {
      if (!canModifyNode) {
        toast.error(t('permission.edit_required'));
        return;
      }
      loadRssFolderConfig(nodeId).then(initial => {
        useSidebarStore.getState().openEditRssFolderDialog(nodeId, initial);
      });
      return;
    }

    navigateToResource(navigate, `/${namespaceId}/${sourceResourceId}/edit`, {
      state: isSmartFolderChild ? { sidebarActiveKey: nodeId } : undefined,
    });
    if (isMobile) setOpenMobile(false);
  };

  const handleRenameFolder = (name: string) => {
    return useSidebarStore
      .getState()
      .rename(sourceResourceId, name)
      .then(() => {
        if (isSmartFolderChild) {
          useSidebarStore.getState().patch(nodeId, { name });
          app.fire('refresh_smart_folder_children', node?.parentId);
        }
        app.fire('update_resource', {
          id: sourceResourceId,
          name,
        } as Resource);
      });
  };

  const handleLocateSource = () => {
    if (!sourceResourceId) return;
    app.fire('scroll_to_resource', sourceResourceId, sourceParentId, 'smooth');
  };

  const addToContext = (type: 'resource' | 'folder') => {
    const contextResource =
      node && isSmartFolderChild
        ? {
            ...node,
            id: sourceResourceId,
            parentId: sourceParentId || node.parentId,
          }
        : node;
    addToChatContext(contextResource!, type);
    if (!loc.pathname.includes('/chat')) {
      // Stay on the resource page and surface Copilot with the new context.
      openCopilotForChatContext(namespaceId, app);
    }
    if (isMobile) setOpenMobile(false);
  };

  const handleAddToChat = () => addToContext('resource');
  const handleAddAllToChat = () => addToContext('folder');

  const handleMoveTo = () => {
    if (node?.resourceType === 'smart_folder' || isSmartFolderChild) {
      return;
    }

    setMoveTo(true);
  };

  const handleDelete = () => {
    if (node?.resourceType === 'smart_folder') {
      if (!canModifyNode) {
        toast.error(t('permission.delete_required'));
        return;
      }
      useSidebarStore.getState().openSmartFolderTrashDialog(nodeId);
      return;
    }

    deleteResource({
      id: nodeId,
      parentId: node?.parentId ?? null,
      namespaceId,
      app,
      resourceType: node?.resourceType,
    });
  };

  const handleUpload = () => {
    if (hasManagedChildren || isSmartFolderChild) {
      return;
    }

    if (blockExpired('sidebar_upload')) return;

    triggerGlobalFileUpload(nodeId);
  };

  const handleMoveFinished = async (
    resourceIds: string[],
    targetId: string
  ) => {
    setMoveTo(false);
    const [resourceId] = resourceIds;
    if (!resourceId || resourceId === targetId) {
      return;
    }

    const before = useSidebarStore.getState();
    const previousParentId = before.nodes[resourceId]?.parentId ?? null;
    const shouldLocate = captureSidebarLocation();
    await before
      .move(resourceId, targetId)
      .then(async () => {
        const after = useSidebarStore.getState();
        if (before.namespaceId !== after.namespaceId) return;
        const currentResourceId = getCurrentResourceId(
          loc.pathname,
          namespaceId
        );
        syncSingleMoveResult({
          app,
          currentResourceId,
          movedId: resourceId,
          previousParentId,
          targetId,
          skipLocate: true,
        });
        if (!shouldLocate() || before.activeId !== after.activeId) return;
        // Locate selects the moved resource. Open it when the detail pane is
        // still showing a different resource.
        if (currentResourceId !== resourceId) {
          navigateToResource(navigate, `/${namespaceId}/${resourceId}`, {
            state: { fromSidebar: true },
          });
          if (isMobile) setOpenMobile(false);
        }
        await locateSidebarResource(resourceId);
      })
      .catch(() => {
        // request.ts handles backend error toasts.
      });
  };

  return {
    node,
    moveTo,
    setMoveTo,
    folderEditOpen,
    setFolderEditOpen,
    handleCreateFile,
    handleCreateFolderWithDialog,
    handleCreateLinkWithDialog,
    handleCreateRssFolder,
    handleEdit,
    handleRenameFolder,
    handleLocateSource,
    handleUpload,
    handleDelete,
    handleMoveTo,
    handleMoveFinished,
    handleAddToChat,
    handleAddAllToChat,
  };
}
