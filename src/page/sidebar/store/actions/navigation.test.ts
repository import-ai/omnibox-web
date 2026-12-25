import type { Resource } from '@/interface';
import {
  batchMoveResources,
  fetchChildren,
  fetchResource,
  fetchResourcesByIds,
} from '@/service/resource';

import { useSidebarStore } from '..';
import { initialState, type TreeNode } from '../types';

jest.mock('@/service/resource', () => ({
  batchMoveResources: jest.fn(),
  fetchChildren: jest.fn(),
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
    mockFetchChildren.mockResolvedValue([]);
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

    await useSidebarStore.getState().expandPathTo(FOLDER_ID, {
      expandTarget: true,
    });

    expect(useSidebarStore.getState().ui.parent.expanded).toBe(true);
    expect(useSidebarStore.getState().ui[FOLDER_ID].expanded).toBe(true);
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
