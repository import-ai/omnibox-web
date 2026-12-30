import copy from 'copy-to-clipboard';
import JSZip from 'jszip';
import {
  ArrowUp,
  Copy,
  Download,
  Files,
  Link,
  MoreHorizontal,
  Move,
  MoveHorizontal,
  Pencil,
  PencilOff,
  RefreshCw,
  Save,
  Trash,
} from 'lucide-react';
// import { Resource } from '@/interface';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import { useResourceTasks } from '@/components/attributes/resource-tasks/ResourceTasksContext';
import { Button } from '@/components/Button';
import { FolderNameDialog } from '@/components/FolderNameDialog';
import { Input } from '@/components/input';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import { usePaywall } from '@/components/paywall/paywallContext';
import PermissionWrapper from '@/components/permission-action/PermissionWrapper';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { Spinner } from '@/components/ui/Spinner';
import { Switch } from '@/components/ui/Switch';
import { ALLOW_FILE_EXTENSIONS } from '@/const';
import useConfig from '@/hooks/useConfig';
import { useDeleteResource } from '@/hooks/useDeleteResource';
import { useIsMobile } from '@/hooks/useMobile';
import useProNamespaces from '@/hooks/useProNamespaces';
import { IUseResource } from '@/hooks/userResource';
import useSmartFolderEntitlements from '@/hooks/useSmartFolderEntitlements';
import { beginBusinessAction, failAction } from '@/lib/businessEvents';
import { trackProductAction } from '@/lib/buttonInteraction';
import { downloadFile } from '@/lib/downloadFile';
import { openFilePicker } from '@/lib/openFilePicker';
import { isStorageQuotaError } from '@/lib/paywallErrors';
import { http } from '@/lib/request';
import { discardResourceDraft } from '@/lib/resourceBusinessEvents';
import { onOverlayClose, trackButtonClick } from '@/lib/trackButtonClick';
import { uploadFiles } from '@/lib/uploadFiles';
import { cn } from '@/lib/utils';
import { clearCache } from '@/page/resource/editor/cache';
import { exportResourceAsPng } from '@/page/resource/exportPng';
import { getTime, parseImageLinks } from '@/page/resource/utils';
import { useMenuTriggerPress } from '@/page/sidebar/components/resource-tree/menuTriggerPress';
import { CreateRssFolderPayload } from '@/page/sidebar/components/rss-folder';
import { CreateRssFolderDialog } from '@/page/sidebar/components/rss-folder/CreateRssFolderDialog';
import { useRssFolderConfig } from '@/page/sidebar/components/rss-folder/useRssFolderConfig';
import {
  CreateSmartFolderPayload,
  CreateSmartFolderRequest,
  SmartFolderResponse,
} from '@/page/sidebar/components/smart-folder';
import { CreateSmartFolderDialog } from '@/page/sidebar/components/smart-folder/CreateSmartFolderDialog';
import { SmartFolderTrashConfirmDialog } from '@/page/sidebar/components/smart-folder/SmartFolderTrashConfirmDialog';
import { syncSmartFolderUpdate } from '@/page/sidebar/components/smart-folder/smartFolderUpdate';
import { syncSingleMoveResult } from '@/page/sidebar/hooks/batchMoveSync';
import { captureSidebarLocation } from '@/page/sidebar/sidebarLocation';
import { useSidebarStore } from '@/page/sidebar/store';
import { renameResource } from '@/service/resource';

import CloseCurrentResource from './CloseCurrentResource';
import { copyContentToClipboard } from './copyContent';
import MoveTo from './move';
import ShareAction from './share';

function normalizeAttachmentLink(
  imageLink: string,
  resourceId: string
): string {
  const editorPrefix = `/${resourceId}/attachments/`;
  if (imageLink.includes(editorPrefix)) {
    return 'attachments/' + imageLink.split('/').pop()!;
  }

  const prefix = `/${resourceId}/`;
  if (imageLink.startsWith(prefix)) {
    const parts = imageLink.split('/');
    return parts.slice(3).join('/');
  }

  // fallback: ensure starts with "attachments/"
  return imageLink.replace(/^\/*attachments\//i, 'attachments/');
}

function downloadMarkdownFile(fileName: string, content: string) {
  const blob = new Blob([content], { type: 'text/markdown' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName.endsWith('.md') ? fileName : `${fileName}.md`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}

const hasTeamspaceCache = new Map<string, boolean>();

export interface IActionProps extends IUseResource {
  wide: boolean;
  onWide: (wide: boolean) => void;
  isHistorical?: boolean;
  onRestore?: () => void;
  onViewCurrent?: () => void;
  restoring?: boolean;
}

export default function Actions(props: IActionProps) {
  const {
    app,
    wide,
    onWide,
    forbidden,
    resource,
    resourceId,
    editPage,
    namespaceId,
    isHistorical = false,
  } = props;
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const loc = useLocation();
  const { resource_id: routeResourceId } = useParams();
  const isMobile = useIsMobile();
  const menuTriggerPress = useMenuTriggerPress();
  const { deleteResource } = useDeleteResource();
  const { config, loading: configLoading } = useConfig();
  const { data: smartFolderEntitlements } = useSmartFolderEntitlements({
    namespaceId,
    disabled: resource?.resource_type !== 'smart_folder',
  });
  const { data: proNamespaces } = useProNamespaces({
    disabled:
      resource?.resource_type !== 'smart_folder' ||
      configLoading ||
      !config.commercial,
  });
  const currentNamespace = proNamespaces.find(item => item.id === namespaceId);
  const { showPaywall } = usePaywall();
  const [open, setOpen] = useState(false);
  const [loading, onLoading] = useState('');
  const [moveTo, setMoveTo] = useState(false);
  const [progress, setProgress] = useState('');
  const [folderEditOpen, setFolderEditOpen] = useState(false);
  const [smartFolderOpen, setSmartFolderOpen] = useState(false);
  const [smartFolderTrashOpen, setSmartFolderTrashOpen] = useState(false);
  const [smartFolderInitial, setSmartFolderInitial] =
    useState<CreateSmartFolderPayload | null>(null);
  const { loadRssFolderConfig, updateRssFolderConfig } =
    useRssFolderConfig(namespaceId);
  const [rssFolderOpen, setRssFolderOpen] = useState(false);
  const [rssFolderInitial, setRssFolderInitial] =
    useState<CreateRssFolderPayload | null>(null);
  const [hasTeamspace, setHasTeamspace] = useState(
    () => hasTeamspaceCache.get(namespaceId) ?? true
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const moveResourceIds = useMemo(
    () => (resource ? [resource.id] : []),
    [resource?.id]
  );
  const canModifyResource =
    (resource?.current_permission || 'full_access') === 'can_edit' ||
    (resource?.current_permission || 'full_access') === 'full_access';
  const isFolder = resource?.resource_type === 'folder';
  const isSmartFolder = resource?.resource_type === 'smart_folder';
  const isRssFolder = resource?.resource_type === 'rss_folder';
  // Backend-managed resources (rss items) render read-only: no edit, rename,
  // move, duplicate or trash.
  const readOnly = resource?.read_only === true;
  // RSS folders mirror smart folders (copy link / trash / wide only); read-only
  // resources keep the file-like actions (copy content / download) but drop
  // duplicate, move, and trash.
  const canUseFileLikeActions = !isFolder && !isSmartFolder && !isRssFolder;
  const canUseRegularResourceActions =
    !isSmartFolder && !isRssFolder && !readOnly;
  // Shared with the related-tasks panel so a failure discovered by polling
  // lights the toolbar retry without a page reload.
  const {
    hasRetryable,
    retrying: tasksRetrying,
    retry: retryTasks,
  } = useResourceTasks();
  const showToolbarRetry =
    hasRetryable &&
    canModifyResource &&
    (resource?.resource_type === 'file' || resource?.resource_type === 'link');

  useEffect(() => {
    if (!namespaceId) return;
    const cached = hasTeamspaceCache.get(namespaceId);
    if (cached !== undefined) {
      setHasTeamspace(cached);
      return;
    }
    http
      .get(`/namespaces/${namespaceId}/root`)
      .then((items: Record<string, { id?: string }>) => {
        const value = Boolean(items.teamspace?.id);
        hasTeamspaceCache.set(namespaceId, value);
        setHasTeamspace(value);
      });
  }, [namespaceId]);

  const handleEdit = () => {
    if (!resource) {
      return;
    }
    if (resource.resource_type === 'folder') {
      setFolderEditOpen(true);
      return;
    }
    if (resource.resource_type === 'smart_folder') {
      if (!canModifyResource) {
        toast.error(t('permission.edit_required'));
        return;
      }
      http
        .get(`/namespaces/${namespaceId}/smart-folders/${resource.id}/config`)
        .then((response: SmartFolderResponse) => {
          setSmartFolderInitial({
            name: response.resource.name || '',
            ownerScope: response.owner_scope || 'private',
            rootScope: response.root_scope || 'private',
            matchMode: response.match_mode || 'all',
            conditions: response.conditions || [],
          });
          setSmartFolderOpen(true);
        });
      return;
    }
    if (resource.resource_type === 'rss_folder') {
      if (!canModifyResource) {
        toast.error(t('permission.edit_required'));
        return;
      }
      loadRssFolderConfig(resource.id).then(initial => {
        setRssFolderInitial(initial);
        setRssFolderOpen(true);
      });
      return;
    }
    navigate(`/${namespaceId}/${resource.id}/edit`, {
      state: loc.state,
    });
  };

  const handleRenameFolder = (name: string) => {
    if (!resource) return Promise.reject();

    return renameResource(namespaceId, resource.id, name).then(delta => {
      app.fire('update_resource', delta);
    });
  };

  const handleUpdateSmartFolder = (payload: CreateSmartFolderRequest) => {
    if (!resource) return Promise.reject();

    const shouldLocate = captureSidebarLocation(resource.id);
    return http
      .patch(
        `/namespaces/${namespaceId}/smart-folders/${resource.id}/config`,
        payload
      )
      .then((response: SmartFolderResponse) => {
        const store = useSidebarStore.getState();
        const { movedParentId } = syncSmartFolderUpdate({
          app,
          store,
          nodeId: resource.id,
          nodeParentId: resource.parent_id,
          payload,
          response,
        });
        if (movedParentId) {
          if (shouldLocate())
            app.fire(
              'scroll_to_resource',
              resource.id,
              movedParentId,
              'instant'
            );
        }
        toast.success(t('smart_folder.edit.success'));
      });
  };

  const handleUpdateRssFolder = (payload: CreateRssFolderPayload) => {
    if (!resource) return Promise.reject();

    return updateRssFolderConfig(resource.id, payload);
  };
  const handleExitEdit = () => {
    if (!resource) {
      return;
    }
    discardResourceDraft(resource.id, 'edit');
    clearCache(resource.id);
    navigate(`/${namespaceId}/${resource.id}`, {
      state: loc.state,
    });
  };
  const handleSave = () => {
    app.fire('save', () => {
      if (!resource) {
        return;
      }
      navigate(`/${namespaceId}/${resource.id}`, {
        state: loc.state,
      });
    });
  };
  const handleAction = (id: string) => {
    const menuTrackNames: Record<string, string> = {
      wide: 'resource_layout_toggle',
      copy_link: 'resource_link_copy',
      copy_content: 'resource_content_copy',
      duplicate: 'resource_document_create',
      download: 'resource_file_download',
      download_as_png: 'resource_image_download',
      download_as_markdown: 'resource_markdown_download',
      retry: 'resource_task_retry',
      move_to: 'resource_move_open',
      move_to_trash: 'resource_document_delete',
      import: 'resource_file_upload',
      add_link: 'resource_link_open',
    };
    const menuTrackName = menuTrackNames[id];
    if (id === 'retry') trackProductAction('product:retry');
    if (menuTrackName) trackButtonClick(menuTrackName);
    if (id === 'wide') {
      onWide(!wide);
      return;
    }
    if (id === 'copy_link') {
      // Citation preview keeps the chat route, so build a resource URL when the
      // open resource is not the current route target.
      const resourceUrl =
        resource && routeResourceId !== resource.id
          ? `${window.location.origin}/${namespaceId}/${resource.id}`
          : location.href;
      const returnValue = copy(resourceUrl);
      if (returnValue) {
        toast.success(t('actions.copy_link_success'), {
          position: 'bottom-right',
        });
      } else {
        toast.error(t('copy.fail'), { position: 'bottom-right' });
      }
      setOpen(false);
      return;
    }
    if (!resource) {
      setOpen(false);
      return;
    }
    if (id === 'copy_content') {
      void copyContentToClipboard(resource.content, t).catch(() => undefined);
      setOpen(false);
      return;
    }
    if (id === 'duplicate') {
      onLoading(id);
      const finish = beginBusinessAction('resource_add', {
        entry: 'duplicate',
        resource_type: resource.resource_type,
      });
      http
        .post(`/namespaces/${namespaceId}/resources/${resource.id}/duplicate`)
        .then(
          result => {
            if (result?.id) finish('success', { resource_id: result.id });
            return result;
          },
          error => {
            failAction(finish, error);
            throw error;
          }
        )
        .then(response => {
          setOpen(false);
          app.fire('generate_resource', resource.id, response);
        })
        .finally(() => {
          onLoading('');
        });
      return;
    }
    if (id === 'download') {
      onLoading(id);
      downloadFile(namespaceId, resource.id, resource.attrs?.original_name)
        .then(() => {
          setOpen(false);
        })
        .finally(() => {
          onLoading('');
        });
      return;
    }
    if (id === 'retry') {
      onLoading('retry');
      retryTasks()
        .then(() => {
          setOpen(false);
        })
        .finally(() => {
          onLoading('');
        });
      return;
    }
    if (id === 'move_to') {
      setMoveTo(true);
      return;
    }
    if (id === 'move_to_trash') {
      if (!resource) {
        setOpen(false);
        return;
      }
      if (!canModifyResource) {
        toast.error(t('permission.delete_required'));
        setOpen(false);
        return;
      }
      if (resource.resource_type === 'smart_folder') {
        setSmartFolderTrashOpen(true);
        setOpen(false);
        return;
      }
      onLoading('move_to_trash');
      deleteResource({
        id: resource.id,
        parentId: resource.parent_id,
        namespaceId,
        resourceType: resource.resource_type,
        onSuccess: () => setOpen(false),
      }).finally(() => {
        onLoading('');
      });
      return;
    }
    if (id === 'import') {
      openFilePicker(fileInputRef.current);
      return;
    }
    if (id === 'add_link') {
      if (!resource) {
        return;
      }
      useSidebarStore.getState().openCreateLinkDialog(resource.id);
      setOpen(false);
      return;
    }
    if (id === 'download_as_png') {
      onLoading('download_as_png');
      exportResourceAsPng(resource.name || t('untitled'))
        .then(() => {
          setOpen(false);
        })
        .catch(() => {
          toast.error(t('actions.export_png_failed'), {
            position: 'bottom-right',
          });
        })
        .finally(() => {
          onLoading('');
        });
      return;
    }
    if (id === 'download_as_markdown') {
      if (!resource.content) {
        toast.error(t('resource.no_content'), {
          position: 'bottom-right',
        });
        setOpen(false);
        return;
      }

      // generate file name: use resource.name, if empty, use "untitled"
      const baseName = resource.name || t('untitled');
      const fileName = baseName.endsWith('.md') ? baseName : `${baseName}.md`;
      const markdownContent = resource.content;

      // Externally hosted images (rss content) are left as-is in the markdown.
      const imageLinks = parseImageLinks(markdownContent).filter(
        item => !/^https?:\/\//i.test(item)
      );
      const imageArray = imageLinks.map(item => {
        const rel = normalizeAttachmentLink(item, resource.id);
        return `${resource.id}/${rel}`;
      });

      // if no image, download markdown file
      if (imageArray.length === 0) {
        downloadMarkdownFile(fileName, markdownContent);
        setOpen(false);
        return;
      }

      // if has image, pack into zip
      onLoading('download_as_markdown');
      const zip = new JSZip();
      const attachmentsFolder = zip.folder('attachments');

      const imagePromises: Promise<void>[] = [];

      imageArray.forEach((imageUrl, idx) => {
        const promise = (async () => {
          try {
            const response = await fetch(imageUrl);

            if (!response.ok) {
              throw new Error(`Failed to fetch image: ${response.statusText}`);
            }

            const imageBlob = await response.blob();
            const arrayBuffer = await imageBlob.arrayBuffer();

            // get file name from image url
            const originalLink = imageLinks[idx];
            const fileName = originalLink.split('/').pop() || `image${idx + 1}`;

            // add to zip
            if (attachmentsFolder) {
              attachmentsFolder.file(fileName, arrayBuffer);
            }
          } catch (error) {
            console.error(`Failed to process image ${idx + 1}:`, error);
            console.error('Image URL:', imageUrl);
          }
        })();

        imagePromises.push(promise);
      });

      // wait for all images to be processed
      Promise.all(imagePromises)
        .then(() => {
          // add markdown file to zip (no modification, keep original)
          zip.file(fileName, markdownContent);

          // generate zip file
          return zip.generateAsync({ type: 'blob' });
        })
        .then(zipBlob => {
          // download zip file
          const url = window.URL.createObjectURL(zipBlob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `${baseName}.zip`;
          link.style.display = 'none';
          document.body.appendChild(link);
          link.click();
          link.remove();
          window.URL.revokeObjectURL(url);
          setOpen(false);
        })
        .catch(error => {
          console.error('Failed to create zip:', error);
          toast.error(t('download.failed'), {
            position: 'bottom-right',
          });
        })
        .finally(() => {
          onLoading('');
        });

      return;
    }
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
    const previousParentId =
      resource?.id === resourceId
        ? resource.parent_id || null
        : (useSidebarStore.getState().nodes[resourceId]?.parentId ?? null);
    const shouldLocate = captureSidebarLocation();
    await useSidebarStore.getState().move(resourceId, targetId);
    syncSingleMoveResult({
      app,
      currentResourceId: resource?.id,
      skipLocate: !shouldLocate(),
      movedId: resourceId,
      previousParentId,
      targetId,
    });
  };

  const handleConfirmTrashSmartFolder = () => {
    if (!resource) return;

    setSmartFolderTrashOpen(false);
    onLoading('move_to_trash');
    deleteResource({
      id: resource.id,
      parentId: resource.parent_id,
      namespaceId,
      resourceType: resource.resource_type,
      onSuccess: () => setOpen(false),
    }).finally(() => {
      onLoading('');
    });
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!resource || !e.target.files) {
      return;
    }
    if (currentNamespace?.expired) {
      showPaywall('namespace_expired', {
        namespaceId,
        tier: currentNamespace.tier,
        isOwner: currentNamespace.is_owner,
        trigger: 'resource_upload',
      });
      e.target.value = '';
      return;
    }
    onLoading('upload_to_folder');
    uploadFiles(e.target.files, {
      namespaceId: namespaceId,
      parentId: resource.id,
      onProgress: ({ done, total }) => {
        setProgress(`${done}/${total}`);
      },
    })
      .then(responses => {
        app.fire('generate_resource', resource.id, responses);
        toast.success(
          t('upload.success', { count: e.target.files?.length || 1 })
        );
      })
      .catch(err => {
        if (isStorageQuotaError(err)) {
          showPaywall(
            currentNamespace?.expired ? 'namespace_expired' : 'storage_limit',
            {
              namespaceId,
              tier: currentNamespace?.tier,
              isOwner: currentNamespace?.is_owner,
              trigger: 'resource_upload',
            }
          );
          return;
        }
        toast.error(err && err.message ? err.message : err, {
          position: 'bottom-right',
        });
      })
      .finally(() => {
        fileInputRef.current!.value = '';
        onLoading('');
        setProgress('');
        setOpen(false);
      });
  };

  if (isHistorical) {
    return null;
  }

  return (
    <div className="flex items-center gap-2 text-sm">
      <div className="hidden font-medium text-muted-foreground md:inline-block">
        {getTime(resource, i18n)}
      </div>
      {resource && resource.id === resourceId && (
        <PermissionWrapper
          requiredPermission={0}
          forbidden={forbidden}
          permission={
            resource.current_permission
              ? resource.current_permission
              : 'full_access'
          }
          // spaceType={resource.space_type}
        >
          <ShareAction
            namespaceId={namespaceId}
            resourceId={resource.id}
            spaceType={resource.space_type}
            resourceType={resource.resource_type}
          />
        </PermissionWrapper>
      )}
      {resource && !readOnly && (
        <PermissionWrapper
          requiredPermission={1}
          forbidden={forbidden}
          permission={resource.current_permission || 'full_access'}
        >
          {editPage ? (
            <>
              <Button
                trackName="resource_document_save"
                variant="ghost"
                size="sm"
                onClick={handleSave}
                className={sidebarToolbarIconButtonClassName}
              >
                <Save />
                {t('header.actions.save')}
              </Button>
              <Button
                trackName="resource_edit_cancel"
                variant="ghost"
                size="sm"
                onClick={handleExitEdit}
                className={sidebarToolbarIconButtonClassName}
              >
                <PencilOff />
                {t('header.actions.discard')}
              </Button>
            </>
          ) : (
            <Button
              trackName="resource_document_edit"
              variant="ghost"
              size="sm"
              onClick={handleEdit}
              className={cn(
                sidebarToolbarIconButtonClassName,
                'w-7 px-0 sm:w-auto sm:px-2.5'
              )}
            >
              <Pencil />
              <span className="sr-only sm:not-sr-only">
                {t('header.actions.edit')}
              </span>
            </Button>
          )}
        </PermissionWrapper>
      )}
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <Tooltip delayDuration={0}>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild {...menuTriggerPress.triggerProps}>
              <Button
                trackName="resource_menu_open"
                variant="ghost"
                size="icon"
                className={`${sidebarToolbarIconButtonClassName} size-7`}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t('common.more_actions')}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          onPointerDownOutside={onOverlayClose(
            'resource_overlay_close',
            'menu'
          )}
          align="end"
          className="w-48 max-w-[calc(100vw-24px)] sm:w-56 animate-none! fade-in-0! fade-out-0! zoom-in-100! zoom-out-100! slide-in-from-top-0! slide-in-from-bottom-0! slide-in-from-left-0! slide-in-from-right-0!"
          {...menuTriggerPress.contentProps}
        >
          <DropdownMenuItem
            className="cursor-pointer gap-2"
            onClick={() => handleAction('copy_link')}
          >
            <Link className="size-4 text-muted-foreground" />
            <span>{t('actions.copy_link')}</span>
          </DropdownMenuItem>
          {canUseFileLikeActions && (
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onClick={() => handleAction('copy_content')}
            >
              <Files className="size-4 text-muted-foreground" />
              <span>{t('actions.copy_content')}</span>
            </DropdownMenuItem>
          )}
          {canUseRegularResourceActions && (
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              data-business-entry="duplicate"
              data-business-placement="resource_menu"
              data-business-button="duplicate"
              data-business-type={resource?.resource_type}
              onClick={() => handleAction('duplicate')}
            >
              {loading === 'duplicate' ? (
                <Spinner />
              ) : (
                <Copy className="size-4 text-muted-foreground" />
              )}
              <span>{t('actions.duplicate')}</span>
            </DropdownMenuItem>
          )}
          {!editPage && canUseFileLikeActions && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger
                className="cursor-pointer gap-2"
                onClick={() => trackButtonClick('resource_download_open')}
              >
                <Download className="size-4 text-muted-foreground" />
                <span>{t('actions.download_as')}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-40 max-w-[calc(100vw-24px)] sm:w-48">
                {resource && resource.resource_type === 'file' && (
                  <DropdownMenuItem
                    className="cursor-pointer whitespace-normal"
                    onClick={() => handleAction('download')}
                  >
                    <span className="min-w-0 wrap-break-word">
                      {t('actions.download')}
                    </span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  className="cursor-pointer whitespace-normal"
                  onClick={() => handleAction('download_as_markdown')}
                >
                  <span className="min-w-0 wrap-break-word">
                    {t('actions.download_as_tooltip', { format: 'Markdown' })}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="cursor-pointer whitespace-normal"
                  disabled={loading === 'download_as_png'}
                  onSelect={event => {
                    event.preventDefault();
                    handleAction('download_as_png');
                  }}
                >
                  {loading === 'download_as_png' ? <Spinner /> : null}
                  <span className="min-w-0 wrap-break-word">
                    {t('actions.download_as_tooltip', { format: 'PNG' })}
                  </span>
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {showToolbarRetry && (
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              disabled={loading === 'retry' || tasksRetrying}
              onSelect={event => {
                event.preventDefault();
                handleAction('retry');
              }}
            >
              {loading === 'retry' || tasksRetrying ? (
                <Spinner />
              ) : (
                <RefreshCw className="size-4 text-muted-foreground" />
              )}
              <span>{t('actions.retry')}</span>
            </DropdownMenuItem>
          )}
          {canUseRegularResourceActions && (
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onClick={() => handleAction('move_to')}
            >
              {loading === 'move_to' ? (
                <Spinner />
              ) : (
                <Move className="size-4 text-muted-foreground" />
              )}
              <span>{t('actions.move_to')}</span>
            </DropdownMenuItem>
          )}
          {resource && !editPage && (
            <CloseCurrentResource namespaceId={namespaceId} />
          )}
          {!readOnly && (
            <DropdownMenuItem
              variant="destructive"
              className="cursor-pointer gap-2"
              onClick={() => handleAction('move_to_trash')}
            >
              {loading === 'move_to_trash' ? (
                <Spinner />
              ) : (
                <Trash className="size-4" />
              )}
              <span>{t('actions.move_to_trash')}</span>
            </DropdownMenuItem>
          )}
          {!isMobile && <DropdownMenuSeparator />}
          {!isMobile && (
            <>
              <DropdownMenuItem
                className="cursor-pointer gap-2"
                onClick={() => handleAction('wide')}
              >
                <div className="flex w-full items-center justify-between">
                  <div className="flex items-center gap-2">
                    {loading === 'wide' ? (
                      <Spinner />
                    ) : (
                      <MoveHorizontal className="size-4 text-muted-foreground" />
                    )}
                    <span>{t('actions.wide')}</span>
                  </div>
                  <Switch checked={wide} />
                </div>
              </DropdownMenuItem>
              {resource && resource.resource_type === 'folder' && (
                <DropdownMenuSeparator />
              )}
            </>
          )}
          {resource && resource.resource_type === 'folder' && (
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              data-business-entry="upload_file"
              data-business-placement="resource_menu"
              data-business-button="folder_upload"
              data-business-type={resource?.resource_type}
              onClick={() => handleAction('import')}
            >
              {loading === 'upload_to_folder' ? (
                <Spinner />
              ) : (
                <ArrowUp className="size-4 text-muted-foreground" />
              )}
              <span>
                {loading === 'upload_to_folder'
                  ? `${t('actions.upload_to_folder')} ${progress}`
                  : t('actions.upload_to_folder')}
              </span>
            </DropdownMenuItem>
          )}
          {resource &&
            canUseRegularResourceActions &&
            !isFolder &&
            !isMobile && <DropdownMenuSeparator />}
          {resource && canUseRegularResourceActions && (
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              data-business-entry="add_link"
              data-business-placement="resource_menu"
              data-business-button="add_link"
              data-business-type={resource?.resource_type}
              onClick={() => handleAction('add_link')}
            >
              <Link className="size-4 text-muted-foreground" />
              <span>{t('actions.add_link')}</span>
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="hidden">
        <Input
          multiple
          type="file"
          ref={fileInputRef}
          onChange={handleUpload}
          accept={ALLOW_FILE_EXTENSIONS}
        />
      </div>
      {resource && (
        <MoveTo
          open={moveTo}
          namespaceId={namespaceId}
          onOpenChange={setMoveTo}
          resourceIds={moveResourceIds}
          sourceResourceType={resource.resource_type}
          onFinished={handleMoveFinished}
        />
      )}
      {resource?.resource_type === 'folder' && (
        <FolderNameDialog
          cancelTrackName="resource_folder_cancel"
          confirmTrackName="resource_folder_save"
          open={folderEditOpen}
          resourceId={resource.id}
          initialName={resource.name || ''}
          title={t('folder.edit_dialog.title')}
          confirmText={t('folder.edit_dialog.submit')}
          onOpenChange={setFolderEditOpen}
          onConfirm={handleRenameFolder}
        />
      )}
      {resource?.resource_type === 'smart_folder' && (
        <CreateSmartFolderDialog
          open={smartFolderOpen}
          currentResourceId={resource.id}
          initialValue={smartFolderInitial}
          title={t('smart_folder.edit.title')}
          confirmText={t('smart_folder.edit.submit')}
          hasTeamspace={hasTeamspace}
          currentNamespace={currentNamespace}
          onOpenChange={setSmartFolderOpen}
          onConfirm={handleUpdateSmartFolder}
        />
      )}
      {resource?.resource_type === 'rss_folder' && (
        <CreateRssFolderDialog
          open={rssFolderOpen}
          currentResourceId={resource.id}
          initialValue={rssFolderInitial}
          title={t('rss_folder.edit.title')}
          confirmText={t('rss_folder.edit.submit')}
          currentNamespace={currentNamespace}
          onOpenChange={setRssFolderOpen}
          onConfirm={handleUpdateRssFolder}
        />
      )}
      {resource?.resource_type === 'smart_folder' && (
        <SmartFolderTrashConfirmDialog
          open={smartFolderTrashOpen}
          retentionDays={smartFolderEntitlements?.trashRetentionDays}
          onOpenChange={setSmartFolderTrashOpen}
          onConfirm={handleConfirmTrashSmartFolder}
        />
      )}
    </div>
  );
}
