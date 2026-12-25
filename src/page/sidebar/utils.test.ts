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
import { clearSidebarActiveKeyFromState, locateSidebarResource } from './utils';
import {
  clearVirtualFolderSpans,
  setVirtualFolderLayout,
} from './virtualFolderSpans';
import { RESOURCE_ROW_HEIGHT } from './virtualResourceTree';

const mockExpandPathTo = jest.fn();
const mockToggleSpace = jest.fn();
const mockActivate = jest.fn();
const mockSidebarState = {
  activeId: null as string | null,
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

describe('locateSidebarResource', () => {
  const detailScroll = jest.fn();
  const frames: FrameRequestCallback[] = [];

  async function flushLocate(locating: Promise<void>) {
    await Promise.resolve();
    frames.shift()?.(0);
    frames.shift()?.(16);
    await locating;
  }

  beforeEach(() => {
    Object.assign(window, { CSS: { escape: (id: string) => id } });
    frames.length = 0;
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      frames.push(callback);
      return frames.length;
    });
    mockExpandPathTo.mockResolvedValue(undefined);
    detailScroll.mockClear();
    mockSidebarState.activeId = null;
    mockActivate.mockImplementation((id: string) => {
      mockSidebarState.activeId = id;
    });
    const detail = document.createElement('div');
    detail.dataset.resourceId = 'target';
    detail.scrollIntoView = detailScroll;
    document.body.appendChild(detail);
  });

  afterEach(() => {
    document.body.replaceChildren();
    clearVirtualFolderSpans('space');
    jest.restoreAllMocks();
    expect(detailScroll).not.toHaveBeenCalled();
    jest.clearAllMocks();
    mockSidebarState.nodes = {
      target: { spaceType: 'private' },
    };
  });

  it('waits for a stable position and scrolls the sidebar container', async () => {
    const container = document.createElement('div');
    container.dataset.sidebar = 'content';
    Object.defineProperty(container, 'clientHeight', { value: 100 });
    container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    const target = document.createElement('div');
    target.dataset.resourceId = 'target';
    target.dataset.resourceRowId = 'target';
    target.getBoundingClientRect = () => ({ top: 200, height: 20 }) as DOMRect;
    container.appendChild(target);
    document.body.appendChild(container);

    await flushLocate(locateSidebarResource('target'));

    expect(mockToggleSpace).toHaveBeenCalledWith('private', true);
    expect(mockActivate).toHaveBeenCalledWith('target');
    expect(container.scrollTop).toBe(160);
  });

  it('animates the sidebar scroller when locate asks for smooth scrolling', async () => {
    const container = document.createElement('div');
    container.dataset.sidebar = 'content';
    Object.defineProperty(container, 'clientHeight', { value: 100 });
    container.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    const scrollTo = jest.fn();
    container.scrollTo = scrollTo;
    const target = document.createElement('div');
    target.dataset.resourceId = 'target';
    target.dataset.resourceRowId = 'target';
    target.getBoundingClientRect = () => ({ top: 200, height: 20 }) as DOMRect;
    container.appendChild(target);
    document.body.appendChild(container);

    await flushLocate(locateSidebarResource('target', { behavior: 'smooth' }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 160, behavior: 'smooth' });
    expect(container.scrollTop).toBe(0);
  });

  it('skips activate and scroll when the locate is aborted', async () => {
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

  function publishTarget(index: number) {
    setVirtualFolderLayout(
      'space',
      Array.from({ length: 120 }, (_, rowIndex) => ({
        kind: 'node' as const,
        id: rowIndex === index ? 'target' : `row-${rowIndex}`,
        depth: 0,
      }))
    );
  }

  function createVirtualList() {
    const container = document.createElement('div');
    container.dataset.sidebar = 'content';
    Object.defineProperty(container, 'clientHeight', { value: 400 });
    container.getBoundingClientRect = () => ({ top: 10 }) as DOMRect;
    container.scrollTo = jest.fn();
    const list = document.createElement('div');
    list.dataset.virtualResourceList = 'space';
    list.getBoundingClientRect = () =>
      ({ top: 50 - container.scrollTop }) as DOMRect;
    container.appendChild(list);
    document.body.appendChild(container);
    return container;
  }

  function expectedTop(index: number) {
    return 40 + index * RESOURCE_ROW_HEIGHT - (400 - RESOURCE_ROW_HEIGHT) / 2;
  }

  it('locates an offscreen row again after scrolling past it', async () => {
    const container = createVirtualList();
    publishTarget(55);

    await flushLocate(locateSidebarResource('target'));
    expect(container.scrollTop).toBe(expectedTop(55));

    container.scrollTop = 4000;
    await flushLocate(locateSidebarResource('target', { behavior: 'smooth' }));
    expect(container.scrollTo).toHaveBeenCalledWith({
      top: expectedTop(55),
      behavior: 'smooth',
    });
  });

  it('uses the updated index if the tree reorders while locating', async () => {
    const container = createVirtualList();
    publishTarget(90);
    const locating = locateSidebarResource('target');
    await Promise.resolve();
    frames.shift()?.(0);
    publishTarget(10);
    frames.shift()?.(16);
    expect(container.scrollTop).toBe(0);
    frames.shift()?.(32);
    await locating;
    expect(container.scrollTop).toBe(expectedTop(10));
  });

  it('stops waiting for a virtual row after the active resource changes', async () => {
    const container = createVirtualList();
    const locating = locateSidebarResource('target');
    await Promise.resolve();
    frames.shift()?.(0);
    mockSidebarState.activeId = 'other';
    publishTarget(80);
    frames.shift()?.(16);
    await locating;
    expect(container.scrollTop).toBe(0);
    expect(frames).toHaveLength(0);
  });

  it('does not reactivate the previous resource after a slow expansion', async () => {
    const locating = locateSidebarResource('target');
    mockSidebarState.activeId = 'other';
    await locating;

    expect(mockActivate).not.toHaveBeenCalled();
    expect(frames).toHaveLength(0);
  });

  it('respects reduced motion when a virtual list appears late', async () => {
    const container = createVirtualList();
    const original = window.matchMedia;
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
    try {
      const locating = locateSidebarResource('target', { behavior: 'smooth' });
      await Promise.resolve();
      frames.shift()?.(0);
      publishTarget(90);
      frames.shift()?.(16);
      frames.shift()?.(32);
      await locating;
      expect(container.scrollTop).toBe(expectedTop(90));
      expect(container.scrollTo).not.toHaveBeenCalled();
    } finally {
      window.matchMedia = original;
    }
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
