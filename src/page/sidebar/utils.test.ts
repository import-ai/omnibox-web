/** @jest-environment jsdom */

import type { Resource } from '@/interface';
import { RSS_ITEM_SORT } from '@/service/resourceSort';

import type { TreeNode } from './store/types';
import {
  createNode,
  getNodeResourceSort,
  insertUnspecifiedChild,
  isBatchSelectableNode,
  isManagedChildrenNode,
} from './store/utils';
import {
  clearSidebarActiveKeyFromState,
  locateSidebarResource,
  showUploadedResource,
} from './utils';
import {
  clearVirtualFolderSpans,
  setVirtualFolderLayout,
} from './virtualFolderSpans';
import { RESOURCE_ROW_HEIGHT } from './virtualResourceTree';

const mockExpandPathTo = jest.fn();
const mockToggleSpace = jest.fn();
const mockActivate = jest.fn();
const mockSidebarState = {
  expandPathTo: mockExpandPathTo,
  toggleSpace: mockToggleSpace,
  activate: mockActivate,
  nodes: {
    target: { spaceType: 'private' },
  },
};

jest.mock('@/const', () => ({ ALLOW_FILE_EXTENSIONS: '' }));

jest.mock('@/lib/openFilePicker', () => ({
  openFilePicker: jest.fn(),
}));

jest.mock('@/page/sidebar/components/smart-folder', () => ({
  isSmartFolderChildResource: jest.fn(),
}));

jest.mock('./store', () => ({
  useSidebarStore: {
    getState: () => mockSidebarState,
  },
}));

async function flushLocate(
  locating: Promise<void>,
  frames: FrameRequestCallback[]
) {
  // expandPathTo resolves first. The virtual-row check settles before
  // centerSidebarElement schedules its animation frames.
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  frames.shift()?.(0);
  frames.shift()?.(16);
  await locating;
}

describe('locateSidebarResource', () => {
  afterEach(() => {
    document.body.replaceChildren();
    clearVirtualFolderSpans('space');
    jest.restoreAllMocks();
    jest.clearAllMocks();
    mockSidebarState.nodes = {
      target: { spaceType: 'private' },
    };
  });

  it.each([
    { source: 'guided', guideId: 'guide', opens: false },
    { source: 'ordinary', guideId: undefined, opens: true },
  ])(
    'reveals a $source upload and only selects an opened file',
    async ({ guideId, opens }) => {
      const frames: FrameRequestCallback[] = [];
      jest
        .spyOn(window, 'requestAnimationFrame')
        .mockImplementation(callback => frames.push(callback));
      const openResource = jest.fn();
      const container = document.createElement('div');
      container.dataset.sidebar = 'content';
      Object.defineProperty(container, 'clientHeight', { value: 100 });
      container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
      const row = document.createElement('div');
      row.dataset.resourceId = 'target';
      row.getBoundingClientRect = () => ({ top: 200, height: 20 }) as DOMRect;
      container.appendChild(row);
      document.body.appendChild(container);
      await flushLocate(
        showUploadedResource('target', guideId, openResource),
        frames
      );
      expect(container.scrollTop).toBe(160);
      if (opens) {
        expect(openResource).toHaveBeenCalledTimes(1);
        expect(mockActivate).toHaveBeenCalledWith('target');
      } else {
        expect(openResource).not.toHaveBeenCalled();
        expect(mockActivate).not.toHaveBeenCalled();
      }
    }
  );

  it('waits for a stable position and scrolls the sidebar container', async () => {
    const frames: FrameRequestCallback[] = [];
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      frames.push(callback);
      return frames.length;
    });
    mockExpandPathTo.mockResolvedValue(undefined);

    const container = document.createElement('div');
    container.dataset.sidebar = 'content';
    Object.defineProperty(container, 'clientHeight', { value: 100 });
    container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    const target = document.createElement('div');
    target.dataset.resourceId = 'target';
    target.getBoundingClientRect = () => ({ top: 200, height: 20 }) as DOMRect;
    container.appendChild(target);
    document.body.appendChild(container);

    await flushLocate(locateSidebarResource('target'), frames);

    expect(mockToggleSpace).toHaveBeenCalledWith('private', true);
    expect(mockActivate).toHaveBeenCalledWith('target');
    expect(container.scrollTop).toBe(160);
  });

  it('animates the sidebar scroller when locate asks for smooth scrolling', async () => {
    const frames: FrameRequestCallback[] = [];
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      frames.push(callback);
      return frames.length;
    });
    mockExpandPathTo.mockResolvedValue(undefined);

    const container = document.createElement('div');
    container.dataset.sidebar = 'content';
    Object.defineProperty(container, 'clientHeight', { value: 100 });
    container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    const scrollTo = jest.fn();
    container.scrollTo = scrollTo;
    const target = document.createElement('div');
    target.dataset.resourceId = 'target';
    target.getBoundingClientRect = () => ({ top: 200, height: 20 }) as DOMRect;
    container.appendChild(target);
    document.body.appendChild(container);

    await flushLocate(
      locateSidebarResource('target', { behavior: 'smooth' }),
      frames
    );

    expect(scrollTo).toHaveBeenCalledWith({ top: 160, behavior: 'smooth' });
    expect(container.scrollTop).toBe(0);
  });

  it('skips activate and scroll when the locate is aborted', async () => {
    const frames: FrameRequestCallback[] = [];
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      frames.push(callback);
      return frames.length;
    });
    let resolveExpand: (() => void) | undefined;
    mockExpandPathTo.mockImplementation(
      () =>
        new Promise<void>(resolve => {
          resolveExpand = resolve;
        })
    );
    mockToggleSpace.mockClear();
    mockActivate.mockClear();

    const controller = new AbortController();
    const locating = locateSidebarResource('target', {
      signal: controller.signal,
    });
    controller.abort();
    resolveExpand?.();
    await locating;

    expect(mockToggleSpace).not.toHaveBeenCalled();
    expect(mockActivate).not.toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });

  it('scrolls an unmounted virtual row by its published index', async () => {
    mockExpandPathTo.mockResolvedValue(undefined);
    const index = 19;
    setVirtualFolderLayout(
      'space',
      Array.from({ length: index + 1 }, (_, rowIndex) => ({
        kind: 'node' as const,
        id: rowIndex === index ? 'target' : `row-${rowIndex}`,
        depth: 0,
      }))
    );
    const container = document.createElement('div');
    container.dataset.sidebar = 'content';
    Object.defineProperty(container, 'clientHeight', { value: 100 });
    container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    const list = document.createElement('div');
    list.dataset.virtualResourceList = 'space';
    list.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    container.appendChild(list);
    document.body.appendChild(container);

    await locateSidebarResource('target');

    expect(container.scrollTop).toBe(
      index * RESOURCE_ROW_HEIGHT - (100 - RESOURCE_ROW_HEIGHT) / 2
    );
  });

  it('animates an unmounted virtual row when locate asks for smooth scrolling', async () => {
    mockExpandPathTo.mockResolvedValue(undefined);
    const index = 19;
    setVirtualFolderLayout(
      'space',
      Array.from({ length: index + 1 }, (_, rowIndex) => ({
        kind: 'node' as const,
        id: rowIndex === index ? 'target' : `row-${rowIndex}`,
        depth: 0,
      }))
    );
    const container = document.createElement('div');
    container.dataset.sidebar = 'content';
    Object.defineProperty(container, 'clientHeight', { value: 100 });
    container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    const scrollTo = jest.fn();
    container.scrollTo = scrollTo;
    const list = document.createElement('div');
    list.dataset.virtualResourceList = 'space';
    list.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    container.appendChild(list);
    document.body.appendChild(container);

    await locateSidebarResource('target', { behavior: 'smooth' });

    expect(scrollTo).toHaveBeenCalledWith({
      top: index * RESOURCE_ROW_HEIGHT - (100 - RESOURCE_ROW_HEIGHT) / 2,
      behavior: 'smooth',
    });
    expect(container.scrollTop).toBe(0);
  });
});

describe('clearSidebarActiveKeyFromState', () => {
  it('removes sidebarActiveKey and keeps other state fields', () => {
    expect(
      clearSidebarActiveKeyFromState({
        fromSidebar: true,
        sidebarActiveKey: 'smart-folder-child-sf-source',
      })
    ).toEqual({
      changed: true,
      nextState: { fromSidebar: true },
    });
  });

  it('returns null when sidebarActiveKey was the only field', () => {
    expect(
      clearSidebarActiveKeyFromState({
        sidebarActiveKey: 'smart-folder-child-sf-source',
      })
    ).toEqual({ changed: true, nextState: null });
  });

  it('is a no-op without sidebarActiveKey', () => {
    expect(clearSidebarActiveKeyFromState({ fromSidebar: true })).toEqual({
      changed: false,
      nextState: { fromSidebar: true },
    });
    expect(clearSidebarActiveKeyFromState(null)).toEqual({
      changed: false,
      nextState: null,
    });
  });
});

describe('insertUnspecifiedChild', () => {
  it('appends in manual sort and prepends before automatic refresh', () => {
    expect(
      insertUnspecifiedChild(['first', 'second'], 'created', true)
    ).toEqual(['first', 'second', 'created']);
    expect(
      insertUnspecifiedChild(['first', 'second'], 'created', false)
    ).toEqual(['created', 'first', 'second']);
  });
});

describe('rss item nodes', () => {
  const rssItem = {
    id: 'item-1',
    name: 'Article',
    parent_id: 'rss-folder',
    resource_type: 'rss_item',
    space_type: 'private',
    has_children: false,
    read_only: true,
  } as unknown as Resource;

  it('marks rss items read-only but still batch-selectable', () => {
    const node = createNode(rssItem, 'rss-folder', 'private');

    expect(node.readOnly).toBe(true);
    expect(node.hasChildren).toBe(false);
    // Read-only governs what a batch may do with them, not whether they can
    // be picked: see getBatchUnsupportedTipKey.
    expect(isBatchSelectableNode(node)).toBe(true);
  });

  it('keeps ordinary resources selectable', () => {
    const node = createNode(
      { ...rssItem, resource_type: 'doc', read_only: false } as Resource,
      'folder',
      'private'
    );

    expect(node.readOnly).toBe(false);
    expect(isBatchSelectableNode(node)).toBe(true);
  });

  it('reports rss folders as managed and expandable only from real children', () => {
    const folder = createNode(
      {
        ...rssItem,
        id: 'rss-folder',
        resource_type: 'rss_folder',
        has_children: true,
        read_only: false,
      } as Resource,
      'root',
      'private'
    );

    expect(folder.hasChildren).toBe(true);
    expect(isManagedChildrenNode(folder)).toBe(true);
  });

  it('sorts rss folder children newest-published first', () => {
    const nodes: Record<string, TreeNode> = {
      'rss-folder': createNode(
        {
          ...rssItem,
          id: 'rss-folder',
          resource_type: 'rss_folder',
          has_children: true,
        } as Resource,
        'root',
        'private'
      ),
      folder: createNode(
        { ...rssItem, id: 'folder', resource_type: 'folder' } as Resource,
        'root',
        'private'
      ),
    };
    const spaceSort = { sort_by: 'title', sort_order: 'asc' } as const;
    const state = {
      nodes,
      resourceSorts: { private: spaceSort, teamspace: spaceSort },
    };

    expect(getNodeResourceSort(state, 'rss-folder')).toEqual(RSS_ITEM_SORT);
    expect(getNodeResourceSort(state, 'folder')).toEqual(spaceSort);
  });
});
