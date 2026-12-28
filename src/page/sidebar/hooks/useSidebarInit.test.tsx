/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { navigateToResource } from '@/page/resource/resourceNavigation';
import { fetchRootResources } from '@/service/resource';
import { fetchResourceSortPreferences } from '@/service/resourceSortPreference';

import { VirtualResourceRows } from '../components/resource-tree/VirtualResourceRows';
import type { LocateSidebarResourceOptions } from '../utils';
import { RESOURCE_ROW_HEIGHT } from '../virtualResourceTree';
import { useSidebarInit } from './useSidebarInit';

const navigate = jest.fn();
const activate = jest.fn((id: string | null) => {
  mockSidebarState.activeId = id;
});
const expandPathTo = jest.fn().mockResolvedValue(undefined);
const locateSidebarResource = jest
  .fn<Promise<void>, [string, LocateSidebarResourceOptions?]>()
  .mockResolvedValue(undefined);
const setNamespaceId = jest.fn();
const setResourceSorts = jest.fn();
const init = jest.fn();
const mockSidebarState = {
  activeId: null as string | null,
  toggleSpace: jest.fn(),
  activate,
  expandPathTo,
  init,
  nodes: {},
  resourceSorts: { private: {}, teamspace: {} },
  rootIds: { private: 'private-root', teamspace: '' },
  setNamespaceId,
  setResourceSorts,
};
let location: {
  pathname: string;
  key?: string;
  state: Record<string, unknown> | null;
} = {
  pathname: '/namespace/chat/conversation',
  state: null as Record<string, unknown> | null,
};

jest.mock('react-router-dom', () => ({
  useLocation: () => location,
  useNavigate: () => navigate,
}));

jest.mock('@/page/resource/resourceNavigation', () => ({
  ...jest.requireActual('@/page/resource/resourceNavigation'),
  navigateToResource: jest.fn(),
}));

beforeAll(() => {
  Object.assign(window, { CSS: { escape: (id: string) => id } });
});

jest.mock('../components/resource-tree/FolderEmptyState', () => () => null);
jest.mock('../components/rss-folder/useRssFolderLinkNames', () => ({}));

jest.mock('@/page/sidebar/store', () => ({
  useSidebarStore: Object.assign(
    (selector: (state: typeof mockSidebarState) => unknown) =>
      selector(mockSidebarState),
    { getState: () => mockSidebarState }
  ),
}));

jest.mock('@/page/sidebar/utils', () => ({
  locateSidebarResource: (...args: Parameters<typeof locateSidebarResource>) =>
    locateSidebarResource(...args),
  clearSidebarActiveKeyFromState: (state: Record<string, unknown> | null) => {
    if (!state || !('sidebarActiveKey' in state)) {
      return { changed: false, nextState: state };
    }
    const nextState = { ...state };
    delete nextState.sidebarActiveKey;
    return {
      changed: true,
      nextState: Object.keys(nextState).length > 0 ? nextState : null,
    };
  },
}));

jest.mock('@/service/resource', () => ({
  fetchRootResources: jest.fn(),
}));

jest.mock('@/service/resourceSortPreference', () => ({
  fetchResourceSortPreferences: jest.fn(),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Probe({
  previewResourceId = null,
  resourceId = '',
  namespaceId = 'namespace',
}: {
  previewResourceId?: string | null;
  resourceId?: string;
  namespaceId?: string;
}) {
  useSidebarInit({
    namespaceId,
    previewResourceId,
    resourceId,
  });
  return null;
}

describe('useSidebarInit Copilot resource sync', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockSidebarState.activeId = null;
    location = {
      pathname: '/namespace/chat/conversation',
      state: null,
    };
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 1;
    });
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    jest.restoreAllMocks();
  });

  it('loads both workspace roots with one request', async () => {
    const roots = {
      private: { id: 'private-root' },
      teamspace: { id: 'teamspace-root' },
    };
    const sorts = {
      private: { sort_by: 'title', sort_order: 'asc' },
      teamspace: { sort_by: 'updated_at', sort_order: 'desc' },
    } as const;
    localStorage.setItem('uid', 'user-1');
    jest.mocked(fetchResourceSortPreferences).mockResolvedValue({
      private: { space_type: 'private', ...sorts.private },
      teamspace: { space_type: 'teamspace', ...sorts.teamspace },
    });
    jest.mocked(fetchRootResources).mockResolvedValue(roots as never);

    await act(async () => {
      root.render(<Probe />);
      await Promise.resolve();
    });

    expect(fetchRootResources).toHaveBeenCalledTimes(1);
    expect(fetchRootResources).toHaveBeenCalledWith(
      'namespace',
      { signal: expect.any(AbortSignal) },
      sorts
    );
    expect(setResourceSorts).toHaveBeenCalledWith(sorts);
    expect(init).toHaveBeenCalledWith(roots);
  });

  it('locates and activates a Copilot preview from a chat route', async () => {
    location.state = { sidebarActiveKey: 'old-smart-folder-row' };

    await act(async () => {
      root.render(<Probe previewResourceId="preview-resource" />);
      await Promise.resolve();
    });

    expect(locateSidebarResource).toHaveBeenCalledWith(
      'preview-resource',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        shouldApply: expect.any(Function),
      })
    );
    expect(activate).toHaveBeenCalledWith('preview-resource');
    expect(navigate).toHaveBeenCalledWith(location.pathname, {
      replace: true,
      state: null,
    });
  });

  it('follows Copilot preview changes and clears selection when it closes', async () => {
    await act(async () => {
      root.render(<Probe previewResourceId="first-resource" />);
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<Probe previewResourceId="second-resource" />);
      await Promise.resolve();
    });

    expect(locateSidebarResource).toHaveBeenLastCalledWith(
      'second-resource',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        shouldApply: expect.any(Function),
      })
    );
    expect(activate).toHaveBeenLastCalledWith('second-resource');

    await act(async () => {
      root.render(<Probe previewResourceId={null} />);
    });

    expect(activate).toHaveBeenLastCalledWith(null);
  });

  it('restores the route resource after a Copilot preview closes', async () => {
    location = { pathname: '/namespace/route-resource', state: null };

    await act(async () => {
      root.render(
        <Probe
          previewResourceId="preview-resource"
          resourceId="route-resource"
        />
      );
      await Promise.resolve();
    });
    await act(async () => {
      root.render(
        <Probe previewResourceId={null} resourceId="route-resource" />
      );
      await Promise.resolve();
    });

    expect(expandPathTo).toHaveBeenLastCalledWith('route-resource', {
      expandTarget: true,
      signal: expect.any(AbortSignal),
    });
    expect(activate).toHaveBeenLastCalledWith('route-resource');
  });

  it('aborts a stale Copilot preview locate when the preview changes', async () => {
    const deferred: Array<{
      resourceId: string;
      options?: { signal?: AbortSignal; shouldApply?: () => boolean };
      resolve: () => void;
    }> = [];
    locateSidebarResource.mockImplementation(
      (
        resourceId: string,
        options?: { signal?: AbortSignal; shouldApply?: () => boolean }
      ) =>
        new Promise<void>(resolve => {
          deferred.push({ resourceId, options, resolve });
        })
    );

    await act(async () => {
      root.render(<Probe previewResourceId="first-resource" />);
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<Probe previewResourceId="second-resource" />);
      await Promise.resolve();
    });

    expect(deferred).toHaveLength(2);
    expect(deferred[0].options?.signal?.aborted).toBe(true);
    expect(deferred[0].options?.shouldApply?.()).toBe(false);
    expect(deferred[1].options?.signal?.aborted).toBe(false);
    expect(deferred[1].options?.shouldApply?.()).toBe(true);

    await act(async () => {
      deferred[0].resolve();
      deferred[1].resolve();
      await Promise.resolve();
    });

    expect(activate).toHaveBeenLastCalledWith('second-resource');
  });

  it('aborts a stale Copilot preview locate when the preview closes', async () => {
    let resolveLocate: (() => void) | undefined;
    let locateOptions:
      { signal?: AbortSignal; shouldApply?: () => boolean } | undefined;
    locateSidebarResource.mockImplementation(
      (
        _resourceId: string,
        options?: { signal?: AbortSignal; shouldApply?: () => boolean }
      ) =>
        new Promise<void>(resolve => {
          locateOptions = options;
          resolveLocate = resolve;
        })
    );

    await act(async () => {
      root.render(<Probe previewResourceId="preview-resource" />);
      await Promise.resolve();
    });
    await act(async () => {
      root.render(<Probe previewResourceId={null} />);
    });

    expect(locateOptions?.signal?.aborted).toBe(true);
    expect(locateOptions?.shouldApply?.()).toBe(false);

    await act(async () => {
      resolveLocate?.();
      await Promise.resolve();
    });

    expect(activate).toHaveBeenLastCalledWith(null);
  });
});

describe('useSidebarInit invite referral', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockSidebarState.activeId = 'first-resource';
    mockSidebarState.nodes = {
      'private-root': { children: ['first-resource'] },
      'first-resource': { id: 'first-resource', children: [] },
    };
    location = {
      pathname: '/namespace/invite-referral',
      state: null,
    };
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    mockSidebarState.nodes = {};
    mockSidebarState.activeId = null;
  });

  it('does not auto-open the first personal resource on invite-referral', async () => {
    await act(async () => {
      root.render(<Probe resourceId="" />);
    });

    expect(navigateToResource).not.toHaveBeenCalled();
    expect(activate).toHaveBeenCalledWith(null);
  });
});

describe('useSidebarInit direct open scroll', () => {
  let root: Root;
  let resourceElement: HTMLDivElement;
  let sidebar: HTMLDivElement;
  let scrollIntoView: jest.Mock;

  const originalResizeObserver = window.ResizeObserver;
  beforeAll(() => {
    window.ResizeObserver = jest.fn().mockImplementation(() => ({
      observe: jest.fn(),
      disconnect: jest.fn(),
    }));
  });
  afterAll(() => {
    window.ResizeObserver = originalResizeObserver;
  });

  async function openResource(key = 'resource-1', index = 90) {
    const rows = Array.from({ length: 120 }, (_, i) => ({
      kind: 'node' as const,
      id: i === index ? key : `row-${i}`,
      depth: 0,
    }));
    await act(async () => {
      root.render(
        <>
          <Probe namespaceId="namespace-1" resourceId="resource-1" />
          <VirtualResourceRows
            listId="private-root"
            publishSpans
            rows={rows}
            renderNode={({ id }) => <div data-resource-row-id={id} />}
          />
        </>
      );
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockSidebarState.activeId = null;
    location = {
      pathname: '/namespace-1/resource-1',
      state: null,
    };
    mockSidebarState.nodes = { 'resource-1': { spaceType: 'private' } };
    sidebar = document.createElement('div');
    sidebar.dataset.sidebar = 'content';
    Object.defineProperty(sidebar, 'clientHeight', { value: 400 });
    document.body.appendChild(sidebar);
    resourceElement = document.createElement('div');
    resourceElement.dataset.resourceId = 'resource-1';
    document.body.appendChild(resourceElement);
    root = createRoot(sidebar);
    scrollIntoView = jest.fn();
    Object.defineProperty(resourceElement, 'scrollIntoView', {
      configurable: true,
      value: scrollIntoView,
    });
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 1;
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    resourceElement.remove();
    sidebar.remove();
    mockSidebarState.nodes = {};
    jest.restoreAllMocks();
  });

  it('positions a directly opened resource without smooth scrolling', async () => {
    await openResource();

    expect(expandPathTo).toHaveBeenCalledWith('resource-1', {
      expandTarget: true,
      signal: expect.any(AbortSignal),
    });
    expect(mockSidebarState.toggleSpace).toHaveBeenCalledWith('private', true);
    expect(mockSidebarState.activeId).toBe('resource-1');
    expect(sidebar.scrollTop).toBe(
      90 * RESOURCE_ROW_HEIGHT - (400 - RESOURCE_ROW_HEIGHT) / 2
    );
    expect(scrollIntoView).not.toHaveBeenCalled();

    // jsdom has no layout engine or automatic scroll events.
    const list = sidebar.querySelector<HTMLElement>(
      '[data-virtual-resource-list]'
    )!;
    list.getBoundingClientRect = () => ({ top: -sidebar.scrollTop }) as DOMRect;
    const row = '[data-resource-row-id="resource-1"]';
    expect(sidebar.querySelector(row)).toBeNull();
    await act(async () => {
      sidebar.dispatchEvent(new Event('scroll'));
    });
    expect(sidebar.querySelector(row)).not.toBeNull();
  });

  it('recenters a repeated search for the same resource only on a new entry', async () => {
    location = { ...location, key: 'one', state: { fromSearch: true } };
    await openResource();
    const centered = sidebar.scrollTop;
    expect(centered).toBeGreaterThan(0);
    sidebar.scrollTop = 0;

    await openResource();
    expect(sidebar.scrollTop).toBe(0);
    location = { ...location, key: 'two', state: { fromSearch: true } };
    await openResource();
    expect(sidebar.scrollTop).toBe(centered);
  });

  it('expands the smart folder and locates its child by sidebar key', async () => {
    const key = 'smart-folder-child-folder-1-resource-1';
    location.state = { sidebarActiveKey: key };
    mockSidebarState.nodes = { 'folder-1': { spaceType: 'private' } };
    await openResource(key, 60);

    expect(expandPathTo).toHaveBeenCalledWith('folder-1', {
      expandTarget: true,
      signal: expect.any(AbortSignal),
    });
    expect(mockSidebarState.toggleSpace).toHaveBeenCalledWith('private', true);
    expect(mockSidebarState.activeId).toBe(key);
    expect(sidebar.scrollTop).toBe(
      60 * RESOURCE_ROW_HEIGHT - (400 - RESOURCE_ROW_HEIGHT) / 2
    );
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('keeps the current scroll position for sidebar navigation', async () => {
    location = {
      pathname: '/namespace-1/resource-1',
      state: { fromSidebar: true },
    };

    await openResource();

    expect(sidebar.scrollTop).toBe(0);
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/namespace-1/resource-1', {
      replace: true,
      state: { fromSidebar: undefined },
    });
    location = {
      ...location,
      key: 'replace',
      state: { fromSidebar: undefined },
    };
    await openResource();
    expect(expandPathTo).not.toHaveBeenCalled();
    expect(sidebar.scrollTop).toBe(0);
  });
});
