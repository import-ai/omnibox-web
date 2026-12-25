import type { SpaceType } from '@/interface';
import { fetchChildren, fetchSmartFolderChildren } from '@/service/resource';
import { RSS_ITEM_SORT, RSS_ITEM_TREE_LIMIT } from '@/service/resourceSort';

import {
  fetchChildrenForSidebarRefresh,
  getExpandedNodeIdsForSidebarRefresh,
  isMissingSmartFolderChild,
} from './sidebarBehavior';
import type { TreeNode } from './store';

jest.mock('@/service/resource', () => ({
  fetchChildren: jest.fn(),
  fetchSmartFolderChildren: jest.fn(),
}));

const mockedFetchChildren = jest.mocked(fetchChildren);
const mockedFetchSmartFolderChildren = jest.mocked(fetchSmartFolderChildren);

function node(resourceType: TreeNode['resourceType']): TreeNode {
  return {
    id: 'rss-folder',
    parentId: 'private',
    spaceType: 'private' as SpaceType,
    name: 'RSS folder',
    resourceType,
    hasChildren: true,
    readOnly: false,
    manualSortInitializedAt: null,
    createdAt: '',
    updatedAt: '',
    children: [],
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

it('falls back only when the current smart folder row leaves the refreshed results', () => {
  const key = 'smart-folder-child-smart-doc';
  const nodes = {
    smart: { ...node('smart_folder'), id: 'smart', children: [key] },
    [key]: { ...node('doc'), id: key, parentId: 'smart' },
  };
  expect(isMissingSmartFolderChild(nodes, key, 'doc')).toBe(false);
  nodes.smart.children = [];
  expect(isMissingSmartFolderChild(nodes, key, 'doc')).toBe(true);
  expect(isMissingSmartFolderChild({}, key, 'doc')).toBe(true);
  expect(isMissingSmartFolderChild({}, key, 'different')).toBe(false);
  expect(isMissingSmartFolderChild({}, 'doc', 'doc')).toBe(false);
});

it('refreshes RSS folder children newest-published first', async () => {
  const children = [{ id: 'item-1' }];
  mockedFetchChildren.mockResolvedValue(children as never);

  await expect(
    fetchChildrenForSidebarRefresh('namespace', node('rss_folder'), {
      sort_by: 'title',
      sort_order: 'asc',
    })
  ).resolves.toEqual(children);
  // A feed's branch shows its newest page rather than the whole archive.
  expect(mockedFetchChildren).toHaveBeenCalledWith(
    'namespace',
    'rss-folder',
    RSS_ITEM_SORT,
    { params: { limit: RSS_ITEM_TREE_LIMIT } }
  );
  expect(mockedFetchSmartFolderChildren).not.toHaveBeenCalled();
});

it('keeps the space sort for regular folders', async () => {
  mockedFetchChildren.mockResolvedValue([] as never);
  const sort = { sort_by: 'title', sort_order: 'asc' } as const;

  await fetchChildrenForSidebarRefresh('namespace', node('folder'), sort);

  expect(mockedFetchChildren).toHaveBeenCalledWith(
    'namespace',
    'rss-folder',
    sort,
    { params: undefined }
  );
});

it('includes an expanded RSS folder in the refresh snapshot', () => {
  const rssFolder = node('rss_folder');
  const nodes = { [rssFolder.id]: rssFolder };
  const rootIds = { private: 'private', teamspace: '' };
  const ui = {
    [rssFolder.id]: { expanded: true, loading: false, loaded: true },
  };

  expect(getExpandedNodeIdsForSidebarRefresh(nodes, ui, rootIds)).toEqual([
    rssFolder.id,
  ]);
});

it('excludes a folder returned by a smart folder from the refresh snapshot', () => {
  const result = node('folder');
  result.attrs = { sidebar: { smart_folder_child: true } };
  const nodes = { [result.id]: result };
  const rootIds = { private: 'private', teamspace: '' };
  const ui = {
    [result.id]: { expanded: true, loading: false, loaded: true },
  };

  expect(getExpandedNodeIdsForSidebarRefresh(nodes, ui, rootIds)).toEqual([]);
});
