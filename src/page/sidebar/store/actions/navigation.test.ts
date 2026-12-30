/** @jest-environment jsdom */

import type { Resource } from '@/interface';
import {
  batchMoveResources,
  fetchChildren,
  fetchResource,
  fetchResourcesByIds,
  updateManualSort,
} from '@/service/resource';

import {
  applyManualDropAndSync,
  syncMoveResult,
} from '../../hooks/batchMoveSync';
import { useSidebarStore } from '..';
import { initialState, type TreeNode } from '../types';

jest.mock('@/service/resource', () => ({
  fetchChildren: jest.fn(),
  updateManualSort: jest.fn(),
  batchMoveResources: jest.fn(),
  fetchResource: jest.fn(),
  fetchResourcesByIds: jest.fn(),
  fetchSmartFolderChildren: jest.fn(),
}));

const mockFetchChildren = fetchChildren as jest.Mock;
const FOLDER_ID = 'folder-1';

function folderNode(): TreeNode {
  return {
    id: FOLDER_ID,
    parentId: null,
    spaceType: 'private',
    name: 'Folder',
    resourceType: 'rss_folder',
    hasChildren: true,
    readOnly: false,
    createdAt: '',
    updatedAt: '',
    manualSortInitializedAt: null,
    children: [],
  };
}

describe('sidebar navigation actions', () => {
  beforeEach(() => {
    mockFetchChildren.mockReset();
    useSidebarStore.setState({
      ...initialState,
      namespaceId: 'namespace-1',
      nodes: { [FOLDER_ID]: folderNode() },
      ui: {
        [FOLDER_ID]: { expanded: false, loading: false, loaded: false },
      },
    });
  });

  it('keeps a folder collapsed when loading finishes after the user closes it', async () => {
    let finishLoading: (children: Resource[]) => void = () => undefined;
    mockFetchChildren.mockReturnValue(
      new Promise<Resource[]>(resolve => {
        finishLoading = resolve;
      })
    );

    const loading = useSidebarStore.getState().expand(FOLDER_ID);
    expect(useSidebarStore.getState().ui[FOLDER_ID]).toMatchObject({
      expanded: true,
      loading: true,
    });

    useSidebarStore.getState().collapse(FOLDER_ID);
    finishLoading([]);
    await loading;

    expect(useSidebarStore.getState().ui[FOLDER_ID]).toMatchObject({
      expanded: false,
      loading: false,
      loaded: true,
    });
  });

  it('reopens a collapsed folder without starting a second request', async () => {
    let finishLoading: (children: Resource[]) => void = () => undefined;
    mockFetchChildren.mockReturnValue(
      new Promise<Resource[]>(resolve => {
        finishLoading = resolve;
      })
    );

    const loading = useSidebarStore.getState().expand(FOLDER_ID);
    useSidebarStore.getState().collapse(FOLDER_ID);
    const reopened = useSidebarStore.getState().expand(FOLDER_ID);

    expect(useSidebarStore.getState().ui[FOLDER_ID]).toMatchObject({
      expanded: true,
      loading: true,
    });
    expect(mockFetchChildren).toHaveBeenCalledTimes(1);

    finishLoading([]);
    await Promise.all([loading, reopened]);
    expect(useSidebarStore.getState().ui[FOLDER_ID]).toMatchObject({
      expanded: true,
      loading: false,
      loaded: true,
    });
  });

  it('keeps the saved link name while the destination is still loading', async () => {
    let finishLoading: (children: Resource[]) => void = () => undefined;
    mockFetchChildren.mockReturnValue(
      new Promise<Resource[]>(resolve => {
        finishLoading = resolve;
      })
    );
    useSidebarStore.setState({
      nodes: {
        [FOLDER_ID]: { ...folderNode(), resourceType: 'folder' },
      },
      ui: {
        [FOLDER_ID]: { expanded: false, loading: false, loaded: false },
      },
      rootIds: { private: FOLDER_ID, teamspace: '' },
    });

    const loading = useSidebarStore.getState().expand(FOLDER_ID);
    await useSidebarStore.getState().restore({
      id: 'link-1',
      parent_id: FOLDER_ID,
      name: '',
      resource_type: 'link',
      space_type: 'private',
      has_children: false,
      attrs: { url: 'https://v.douyin.com/1vtkpRm_WQU/' },
    } as Resource);

    expect(useSidebarStore.getState().nodes['link-1']?.name).toBe(
      'https://v.douyin.com/1vtkpRm_WQU/'
    );
    expect(useSidebarStore.getState().nodes[FOLDER_ID].children).toContain(
      'link-1'
    );
    expect(mockFetchChildren).toHaveBeenCalledTimes(1);

    useSidebarStore.getState().refreshChildren(FOLDER_ID, []);
    expect(useSidebarStore.getState().nodes['link-1']?.name).toBe(
      'https://v.douyin.com/1vtkpRm_WQU/'
    );
    expect(useSidebarStore.getState().nodes[FOLDER_ID].children).toContain(
      'link-1'
    );

    finishLoading([
      {
        id: 'link-1',
        parent_id: FOLDER_ID,
        name: '',
        resource_type: 'link',
        has_children: false,
        attrs: { url: 'https://v.douyin.com/1vtkpRm_WQU/' },
      } as Resource,
    ]);
    await loading;

    expect(useSidebarStore.getState().nodes['link-1']?.name).toBe(
      'https://v.douyin.com/1vtkpRm_WQU/'
    );
    expect(useSidebarStore.getState().nodes[FOLDER_ID].children).toEqual([
      'link-1',
    ]);
  });
});

function setupTree() {
  const item = (
    id: string,
    parentId: string | null,
    children: string[] = []
  ): TreeNode => ({
    ...folderNode(),
    resourceType: 'folder',
    id,
    parentId,
    children,
  });
  useSidebarStore.setState({
    ...initialState,
    namespaceId: 'ns',
    activeId: 'X',
    rootIds: { private: 'root', teamspace: '' },
    nodes: {
      root: item('root', null, ['P', 'X', 'Y']),
      P: item('P', 'root'),
      X: item('X', 'root'),
      Y: item('Y', 'root'),
    },
    ui: { root: { expanded: true, loaded: true, loading: false } },
  });
  return useSidebarStore.getState();
}

it('uses the search path when a child has no parent metadata', async () => {
  const store = setupTree();
  const target = {
    id: 'T',
    resource_type: 'doc',
    space_type: 'private',
    has_children: false,
  } as Resource;
  jest.mocked(fetchResource).mockResolvedValueOnce({
    ...target,
    path: [
      { id: 'root', name: 'root' },
      { id: 'P', name: 'P' },
    ],
  });
  jest.mocked(fetchResourcesByIds).mockResolvedValueOnce([target]);
  mockFetchChildren.mockReset().mockResolvedValueOnce([target]);
  await store.expandPathTo('T');
  const { nodes, ui } = useSidebarStore.getState();
  expect(nodes.T.parentId).toBe('P');
  expect(nodes.root.children).not.toContain('T');
  expect(ui.P).toMatchObject({ loaded: true, expanded: true });
});

it('blocks stale manual writes until the new order has actually loaded', async () => {
  const store = setupTree();
  const drop = { dragId: 'Y', targetId: 'X', position: 'before' } as const;
  const write = jest.mocked(updateManualSort).mockClear();
  store.setResourceSort('private', { sort_by: 'manual', sort_order: 'asc' });
  await store.applyManualDrop(drop);
  expect(write).not.toHaveBeenCalled();
  store.refreshChildren(
    'root',
    ['X', 'P', 'Y'].map(id => ({
      id,
      parent_id: 'root',
      has_children: false,
      space_type: 'private',
      resource_type: 'folder',
    }))
  );
  await store.applyManualDrop(drop);
  expect(write.mock.calls[0][1].orders).toEqual([
    { parent_id: 'root', resource_ids: ['Y', 'X', 'P'] },
  ]);
});

it('finishes a shared child read without reopening a cancelled search path', async () => {
  const store = setupTree();
  const controller = new AbortController();
  let finish!: (children: Resource[]) => void;
  mockFetchChildren.mockReset().mockReturnValue(
    new Promise<Resource[]>(resolve => {
      finish = resolve;
    })
  );
  const pending = store.expandPathTo('P', {
    expandTarget: true,
    signal: controller.signal,
  });
  controller.abort();
  finish(
    ['S', 'T'].map(id => ({
      id,
      parent_id: 'P',
      has_children: false,
      resource_type: 'doc',
      space_type: 'private',
    }))
  );
  await pending;
  const state = useSidebarStore.getState();
  expect(state.ui.P).toMatchObject({
    loaded: true,
    expanded: false,
    loading: false,
  });
  expect(state.nodes.P.children).toEqual(['S', 'T']);
  await state.expandPathTo('T');
  expect(useSidebarStore.getState().ui.P.expanded).toBe(true);
  expect(mockFetchChildren).toHaveBeenCalledTimes(1);
});

it('reveals only the active move and waits for the full destination list', async () => {
  const store = setupTree();
  store.setResourceSort('private', { sort_by: 'manual', sort_order: 'asc' });
  const app = { fire: jest.fn() };
  jest
    .mocked(batchMoveResources)
    .mockResolvedValue({ success_ids: ['X', 'Y'], failed_ids: [] });
  const ids = [...Array.from({ length: 120 }, (_, i) => String(i)), 'X', 'Y'];
  mockFetchChildren.mockReset().mockImplementation(async (_, parentId) =>
    parentId === 'root'
      ? [
          {
            id: 'P',
            parent_id: 'root',
            resource_type: 'folder',
            has_children: true,
          },
        ]
      : ids.map(id => ({ id, parent_id: 'P', resource_type: 'doc' }))
  );
  const result = await store.batchMove(['X', 'Y'], 'P');
  syncMoveResult({
    app,
    movedIds: result.success,
    previousParentIds: { X: 'root', Y: 'root' },
    targetId: 'P',
  });
  expect(app.fire).toHaveBeenCalledWith(
    'scroll_to_resource',
    'X',
    undefined,
    'instant'
  );
  await store.expandPathTo('X');
  const { nodes } = useSidebarStore.getState();
  expect(nodes.root.children).toEqual(['P']);
  expect(nodes.P.children).toEqual(ids);
  expect(mockFetchChildren.mock.calls.map(([, id]) => id).sort()).toEqual([
    'P',
    'root',
  ]);
});

it('serializes drops and resolves the second anchor after the first move', async () => {
  setupTree();
  useSidebarStore.setState({
    resourceSorts: {
      ...initialState.resourceSorts,
      private: { sort_by: 'manual', sort_order: 'asc' },
    },
  });
  const app = { fire: jest.fn() };
  mockFetchChildren.mockReset().mockResolvedValue([]);
  const drop = (
    dragId: string,
    targetId: string,
    position: 'before' | 'inside'
  ) => applyManualDropAndSync({ dragId, targetId, position }, app, jest.fn());
  await Promise.all([drop('Y', 'P', 'inside'), drop('X', 'Y', 'before')]);
  expect(useSidebarStore.getState().nodes.P.children).toEqual(['X', 'Y']);
  expect(
    app.fire.mock.calls.filter(([event]) => event === 'scroll_to_resource')
  ).toEqual([['scroll_to_resource', 'X', undefined, 'instant']]);
});
