import type { SpaceType } from '@/interface';
import {
  getSmartFolderParentIdFromChildKey,
  isSmartFolderChildResource,
} from '@/page/sidebar/components/smart-folder';
import type { NodeUI, TreeNode } from '@/page/sidebar/store';

import { collectParentIds } from './store/utils';

export function isMissingSmartFolderChild(
  nodes: Record<string, TreeNode>,
  key: string,
  resourceId: string
) {
  const parentId = getSmartFolderParentIdFromChildKey(key, resourceId);
  return (
    !!parentId && (!nodes[key] || !nodes[parentId]?.children.includes(key))
  );
}

export function getExpandedNodeIdsForSidebarRefresh(
  nodes: Record<string, TreeNode>,
  ui: Record<string, NodeUI>,
  rootIds: Record<SpaceType, string>,
  selectedId?: string | null
) {
  // Refresh selected ancestors in place, without opening them before the
  // results arrive. The user can navigate elsewhere while the read is pending.
  const path = new Set(selectedId ? collectParentIds(nodes, selectedId) : []);
  const rootIdSet = new Set(Object.values(rootIds).filter(Boolean));

  return Object.entries(ui)
    .filter(([id, nodeUI]) => {
      const node = nodes[id];
      return (
        !!node &&
        !isSmartFolderChildResource(node) &&
        ((nodeUI.expanded && nodeUI.loaded) || path.has(id)) &&
        (node.hasChildren ||
          node.resourceType === 'folder' ||
          node.resourceType === 'smart_folder' ||
          node.resourceType === 'rss_folder') &&
        !rootIdSet.has(id)
      );
    })
    .map(([id]) => id);
}
