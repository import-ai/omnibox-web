import type { UploadFileTransport } from '@/lib/presignedUpload';
import { uploadResource } from '@/service/resource';

import { refreshSortedChildren } from '../refreshSortedChildren';
import type { SidebarGet, SidebarSet } from '../types';
import { createNode, ensureUI, insertUnspecifiedChild } from '../utils';

export function buildUploadActions(set: SidebarSet, get: SidebarGet) {
  const lastProgressTimes = new Map<string, number>();
  const activeUploads = new Map<string, Promise<string>>();

  return {
    uploadFiles: (
      parentId: string,
      files: FileList,
      guideId?: string,
      uploadFile?: UploadFileTransport
    ) => {
      const { namespaceId } = get();
      const parent = get().nodes[parentId];
      if (!parent) return Promise.reject(new Error('Parent not found'));

      const uploadKey = `${namespaceId}:${parentId}`;
      const active = activeUploads.get(uploadKey);
      if (active) return active;

      const upload = (async () => {
        set(s => {
          s.dialogs.upload[parentId] = '';
        });

        let added = false;
        try {
          const response = await uploadResource(files, {
            parentId,
            namespaceId,
            guideId,
            uploadFile,
            // Commit each success, including the prefix of a failed batch.
            onUploaded: res => {
              if (get().namespaceId !== namespaceId || !get().nodes[parentId])
                return;
              const node = createNode(res, parentId, parent.spaceType);
              set(s => {
                const p = s.nodes[parentId];
                s.nodes[node.id] = node;
                p.children = insertUnspecifiedChild(
                  p.children,
                  node.id,
                  s.resourceSorts[parent.spaceType].sort_by === 'manual'
                );
                p.hasChildren = true;
                ensureUI(s, parentId).expanded = true;
              });
              if (guideId) get().toggleSpace(parent.spaceType, true);
              added = true;
            },
            onProgress: ({ done, total }) => {
              if (get().namespaceId !== namespaceId) return;
              const now = Date.now();
              const last = lastProgressTimes.get(parentId) || 0;
              if (now - last < 100) return;
              lastProgressTimes.set(parentId, now);
              set(s => {
                s.dialogs.upload[parentId] = `${done}/${total}`;
              });
            },
          });

          return response[response.length - 1].id;
        } finally {
          if (
            added &&
            get().namespaceId === namespaceId &&
            get().resourceSorts[parent.spaceType].sort_by !== 'manual'
          ) {
            await refreshSortedChildren(get, parentId);
          }
          if (get().namespaceId === namespaceId)
            set(s => {
              delete s.dialogs.upload[parentId];
            });
        }
      })();

      activeUploads.set(uploadKey, upload);
      const clearActiveUpload = () => {
        if (activeUploads.get(uploadKey) === upload)
          activeUploads.delete(uploadKey);
      };
      void upload.then(clearActiveUpload, clearActiveUpload);
      return upload;
    },
  };
}
