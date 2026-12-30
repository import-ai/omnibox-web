/** @jest-environment jsdom */

import type { Resource } from '@/interface';
import {
  batchMoveResources,
  fetchChildren,
  fetchResource,
  fetchResourcesByIds,
  fetchSmartFolderChildren,
  updateManualSort,
} from '@/service/resource';

import { useSidebarStore } from '..';
import { initialState, type TreeNode } from '../types';

jest.mock('@/service/resource', () => ({
  batchMoveResources: jest.fn(),
  fetchChildren: jest.fn(),
  fetchResource: jest.fn(),
  fetchResourcesByIds: jest.fn(),
  fetchSmartFolderChildren: jest.fn(),
  updateManualSort: jest.fn(),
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

  it.each(['resource', 'path'])(
    'ignores a cancelled %s lookup before it can expand the old path',
    async stage => {
      const controller = new AbortController();
      const target = {
        id: 'a',
        parent_id: FOLDER_ID,
        space_type: 'private',
        path: [{ id: FOLDER_ID }, { id: 'a' }],
      } as Resource;
      jest.mocked(fetchResource).mockImplementationOnce(async () => {
        if (stage === 'resource') controller.abort();
        return target;
      });
      jest.mocked(fetchResourcesByIds).mockImplementation(async () => {
        controller.abort();
        return [target];
      });

      await useSidebarStore
        .getState()
        .expandPathTo('a', { signal: controller.signal });

      expect(useSidebarStore.getState().nodes.a).toBeUndefined();
      expect(useSidebarStore.getState().ui[FOLDER_ID].expanded).toBe(false);
      expect(mockFetchChildren).not.toHaveBeenCalled();
    }
  );

  it('allows a new search to load the same folder after cancelling the old one', async () => {
    const controller = new AbortController();
    let finish!: (list: Resource[]) => void;
    mockFetchChildren.mockReturnValueOnce(
      new Promise<Resource[]>(resolve => {
        finish = resolve;
      })
    );
    const { expand } = useSidebarStore.getState();
    const old = expand(FOLDER_ID, controller.signal);
    controller.abort();
    expect(useSidebarStore.getState().ui[FOLDER_ID]).toMatchObject({
      expanded: false,
      loading: false,
    });
    mockFetchChildren.mockResolvedValueOnce([{ id: 'new' }]);
    await expand(FOLDER_ID);
    finish([{ id: 'old' } as Resource]);
    await old;
    expect(useSidebarStore.getState().nodes[FOLDER_ID].children).toEqual([
      'new',
    ]);
  });

  it('keeps a clicked folder visible when its pending search path is cancelled', async () => {
    // Search has published the path, but both ancestor lists are incomplete.
    const parent = { ...folderNode(), resourceType: 'folder' as const };
    const folder = { ...parent, id: 'folder-2', parentId: parent.id };
    const doc = {
      ...parent,
      id: 'doc',
      parentId: folder.id,
      resourceType: 'doc' as const,
      hasChildren: false,
    };
    useSidebarStore.setState({
      activeId: doc.id,
      nodes: {
        [parent.id]: { ...parent, children: [folder.id] },
        [folder.id]: { ...folder, children: [doc.id] },
        [doc.id]: doc,
      },
    });
    let finish!: (items: Resource[]) => void;
    mockFetchChildren.mockReturnValue(
      new Promise<Resource[]>(resolve => {
        finish = resolve;
      })
    );
    const controller = new AbortController();
    const store = useSidebarStore.getState();
    const search = store.expandPathTo(doc.id, { signal: controller.signal });
    expect(mockFetchChildren).toHaveBeenCalledTimes(2);

    store.activate(folder.id);
    controller.abort();
    finish([]);
    await search;

    const { activeId, ui, nodes } = useSidebarStore.getState();
    expect(activeId).toBe(folder.id);
    expect(nodes[parent.id].children).toEqual([folder.id]);
    expect(ui[parent.id]).toMatchObject({ expanded: true, loading: false });
    expect(ui[folder.id]).toMatchObject({ expanded: true, loading: false });
  });

  it('drops filtered-out virtual children on reopening a smart folder', async () => {
    const folder = {
      ...folderNode(),
      resourceType: 'smart_folder' as const,
      children: ['old'],
    };
    useSidebarStore.setState({
      nodes: {
        [FOLDER_ID]: folder,
        old: { ...folderNode(), id: 'old', parentId: FOLDER_ID },
      },
      activeId: 'old',
    });
    jest.mocked(fetchSmartFolderChildren).mockResolvedValueOnce([]);

    await useSidebarStore.getState().expand(FOLDER_ID);

    expect(useSidebarStore.getState().nodes[FOLDER_ID].children).toEqual([]);
    expect(useSidebarStore.getState().nodes.old).toBeUndefined();
    expect(useSidebarStore.getState().activeId).toBeNull();
  });

  it('discards destination nodes loaded for the previous workspace', async () => {
    const destination = {
      id: 'target',
      space_type: 'private',
      path: [{ id: 'target' }],
    } as Resource;
    jest.mocked(fetchResource).mockResolvedValueOnce(destination);
    jest.mocked(fetchResourcesByIds).mockImplementationOnce(async () => {
      useSidebarStore.setState({ namespaceId: 'namespace-2', nodes: {} });
      return [destination];
    });

    await useSidebarStore.getState().expandPathTo('target');
    expect(useSidebarStore.getState().nodes.target).toBeUndefined();
  });

  it('keeps a batch move to an uncached destination reachable on later locates', async () => {
    const folder = { ...folderNode(), resourceType: 'folder' as const };
    const doc = { ...folder, resourceType: 'doc' as const, hasChildren: false };
    useSidebarStore.setState({
      rootIds: { private: 'root', teamspace: '' },
      nodes: {
        root: { ...folder, id: 'root', children: ['doc', 'other', 'parent'] },
        parent: {
          ...folder,
          id: 'parent',
          parentId: 'root',
          hasChildren: false,
        },
        doc: { ...doc, id: 'doc', parentId: 'root' },
        other: { ...doc, id: 'other', parentId: 'root' },
      },
      activeId: 'doc',
      resourceSorts: {
        ...initialState.resourceSorts,
        private: { sort_by: 'manual', sort_order: 'asc' },
      },
    });
    const destination = {
      id: 'target',
      parent_id: 'parent',
      space_type: 'private',
      resource_type: 'folder',
      path: [{ id: 'root' }, { id: 'parent' }, { id: 'target' }],
    } as Resource;
    jest.mocked(fetchResource).mockResolvedValueOnce(destination);
    jest.mocked(fetchResourcesByIds).mockResolvedValueOnce([destination]);
    mockFetchChildren.mockImplementation(async (_ns, id) =>
      id === 'target'
        ? [{ id: 'doc', parent_id: 'target', resource_type: 'doc' }]
        : []
    );
    jest.mocked(batchMoveResources).mockResolvedValueOnce({
      success_ids: ['doc'],
      failed_ids: ['other'],
    });

    const store = useSidebarStore.getState();
    await store.batchMove(['doc', 'other'], 'target');
    const { nodes } = useSidebarStore.getState();
    expect(nodes.doc.parentId).toBe('target');
    expect(nodes.root.children).not.toContain('doc');
    expect(nodes.root.children).toContain('other');
    expect(nodes.other.parentId).toBe('root');
    expect(nodes.parent.hasChildren).toBe(true);
    expect(nodes.parent.children).toContain('target');
    expect(nodes.target.children).toEqual(['doc']);

    store.collapse('parent');
    await store.expandPathTo('doc', { expandTarget: true });
    expect(useSidebarStore.getState().ui.parent.expanded).toBe(true);
    expect(useSidebarStore.getState().ui.target.expanded).toBe(true);
  });

  it('reopens a collapsed ancestor of an already expanded target', async () => {
    useSidebarStore.setState({
      nodes: {
        parent: {
          ...folderNode(),
          id: 'parent',
          resourceType: 'folder',
          children: [FOLDER_ID],
        },
        [FOLDER_ID]: { ...folderNode(), parentId: 'parent' },
      },
    });
    mockFetchChildren.mockResolvedValue([]);
    await useSidebarStore.getState().expand(FOLDER_ID);
    await useSidebarStore.getState().expand('parent');
    useSidebarStore.getState().collapse('parent');
    mockFetchChildren.mockClear();

    await useSidebarStore.getState().expandPathTo(FOLDER_ID, {
      expandTarget: true,
    });

    expect(useSidebarStore.getState().ui.parent.expanded).toBe(true);
    expect(useSidebarStore.getState().ui[FOLDER_ID].expanded).toBe(true);
    expect(mockFetchChildren).not.toHaveBeenCalled();
  });

  it.each(['expand', 'drop'])(
    'keeps a manual drop when another %s starts before the folder loads',
    async action => {
      const folder = { ...folderNode(), resourceType: 'folder' as const };
      const doc = {
        ...folder,
        id: 'doc',
        resourceType: 'doc' as const,
        hasChildren: false,
        parentId: 'a',
      };
      useSidebarStore.setState({
        nodes: {
          a: { ...folder, id: 'a', children: ['doc', 'other'] },
          b: { ...folder, id: 'b' },
          doc,
          other: { ...doc, id: 'other' },
        },
        rootIds: { private: 'root', teamspace: '' },
        ui: { b: { expanded: false, loaded: false, loading: false } },
        activeId: 'doc',
      });
      const store = useSidebarStore.getState();
      store.setResourceSort('private', {
        sort_by: 'manual',
        sort_order: 'asc',
      });
      const existing = { id: 'existing', parent_id: 'b', resource_type: 'doc' };
      const writes = jest
        .mocked(updateManualSort)
        .mockClear()
        .mockResolvedValue(undefined);
      mockFetchChildren
        .mockResolvedValueOnce(action === 'expand' ? [] : [existing])
        .mockImplementationOnce(async () => {
          // Let the superseded read finish before the expansion publishes its list.
          await Promise.resolve();
          return [existing];
        });
      const drop = (dragId: string) =>
        store.applyManualDrop({ dragId, targetId: 'b', position: 'inside' });
      await Promise.all([
        drop('doc'),
        action === 'expand' ? store.expand('b') : drop('other'),
      ]);

      const moved = action === 'expand' ? ['doc'] : ['doc', 'other'];
      expect(writes.mock.calls.map(([, body]) => body.resource_id)).toEqual(
        moved
      );
      const { nodes, activeId } = useSidebarStore.getState();
      expect(nodes.a.children).toEqual(action === 'expand' ? ['other'] : []);
      expect(nodes.b.children).toEqual(['existing', ...moved]);
      expect(nodes.doc.parentId).toBe('b');
      expect(activeId).toBe('doc');
      expect(writes.mock.calls.at(-1)?.[1].orders).toContainEqual({
        parent_id: 'b',
        resource_ids: ['existing', ...moved],
      });
    }
  );

  it.each(['move', 'reorder'])(
    'ignores a late expand after a committed %s',
    async action => {
      const parent = { ...folderNode(), resourceType: 'folder' as const };
      const doc = {
        ...parent,
        id: 'doc',
        resourceType: 'doc' as const,
        hasChildren: false,
        parentId: 'b',
      };
      useSidebarStore.setState({
        nodes: {
          a: { ...parent, id: 'a' },
          b: { ...parent, id: 'b', children: ['other', 'doc'] },
          doc,
          other: { ...doc, id: 'other' },
        },
        rootIds: { private: 'root', teamspace: '' },
        ui: {
          a: { expanded: true, loaded: true, loading: false },
          b: { expanded: false, loaded: true, loading: false },
        },
        activeId: 'doc',
      });
      let finish!: (items: Resource[]) => void;
      mockFetchChildren.mockReturnValueOnce(
        new Promise<Resource[]>(resolve => {
          finish = resolve;
        })
      );
      const pending = useSidebarStore.getState().expand('b');
      const back = action === 'move';
      jest.mocked(updateManualSort).mockResolvedValueOnce(undefined);
      await useSidebarStore.getState().applyManualDrop({
        dragId: 'doc',
        targetId: back ? 'a' : 'other',
        position: back ? 'inside' : 'before',
      });
      expect(useSidebarStore.getState().nodes.b.children).toEqual(
        back ? ['other'] : ['doc', 'other']
      );
      finish(
        ['other', 'doc'].map(id => ({ id, resource_type: 'doc' }) as Resource)
      );
      await pending;
      const { nodes, ui, activeId } = useSidebarStore.getState();
      expect(nodes.b.children).toEqual(back ? ['other'] : ['doc', 'other']);
      expect(nodes.a.children).toEqual(back ? ['doc'] : []);
      expect(nodes.doc.parentId).toBe(back ? 'a' : 'b');
      expect(activeId).toBe('doc');
      expect(ui.b.loading).toBe(false);
    }
  );

  it('loads the current sort when revealing a previously folded folder', async () => {
    const child = { id: 'doc', parent_id: FOLDER_ID, resource_type: 'doc' };
    const other = { ...child, id: 'other' };
    useSidebarStore.setState({
      nodes: { [FOLDER_ID]: { ...folderNode(), resourceType: 'folder' } },
    });
    const store = useSidebarStore.getState();
    mockFetchChildren
      .mockResolvedValueOnce([other, child])
      .mockResolvedValueOnce([child, other]);
    await store.expand(FOLDER_ID);
    store.collapse(FOLDER_ID);
    const sort = { sort_by: 'title', sort_order: 'asc' } as const;
    store.setResourceSort('private', sort);
    await store.expandPathTo('doc');
    expect(mockFetchChildren).toHaveBeenCalledTimes(2);
    expect(mockFetchChildren.mock.calls[1][2]).toEqual(sort);
    expect(useSidebarStore.getState().nodes[FOLDER_ID].children).toEqual([
      'doc',
      'other',
    ]);
  });

  it('keeps a newer parent when an older path lookup resolves', async () => {
    const old = { ...folderNode(), resourceType: 'folder' as const };
    const next = { ...old, id: 'new' };
    const child = {
      id: 'doc',
      parent_id: FOLDER_ID,
      resource_type: 'doc',
      space_type: 'private',
      path: [{ id: FOLDER_ID }],
    } as Resource;
    const loaded = { expanded: true, loaded: true, loading: false };
    useSidebarStore.setState({
      nodes: { [FOLDER_ID]: old, new: next },
      ui: { [FOLDER_ID]: loaded, new: { ...loaded } },
    });
    jest.mocked(fetchResource).mockResolvedValueOnce(child);
    jest.mocked(fetchResourcesByIds).mockImplementationOnce(async () => {
      useSidebarStore
        .getState()
        .refreshChildren('new', [{ ...child, parent_id: 'new' }]);
      return [child];
    });
    await useSidebarStore.getState().expandPathTo('doc');
    const { nodes } = useSidebarStore.getState();
    expect(nodes.doc.parentId).toBe('new');
    expect(nodes.new.children).toEqual(['doc']);
    expect(nodes[FOLDER_ID].children).toEqual([]);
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
        space_type: 'private',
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
