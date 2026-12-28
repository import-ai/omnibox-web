/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { http } from '@/lib/request';
import { RssItemFeedBadge } from '@/page/sidebar/components/rss-folder/RssItemFeedBadge';
import {
  clearRssFolderLinkNamesCache,
  useRssItemFeedName,
} from '@/page/sidebar/components/rss-folder/useRssFolderLinkNames';

import { useSidebarEvents } from './useSidebarEvents';

const NAMESPACE_ID = 'ns-1';
const FOLDER_ID = 'rss-folder-1';
const FEED_A = 'link-a';

type AppHandler = (...args: any[]) => void;

/** The `on`/`fire` half of the app hub, which is all this adapter uses. */
const app = {
  handlers: new Map<string, Set<AppHandler>>(),
  on(event: string, handler: AppHandler) {
    const handlers = app.handlers.get(event) || new Set<AppHandler>();
    handlers.add(handler);
    app.handlers.set(event, handlers);
    return () => handlers.delete(handler);
  },
  fire(event: string, ...args: any[]) {
    for (const handler of app.handlers.get(event) || []) {
      handler(...args);
    }
  },
};
const mockSidebarState = {
  namespaceId: NAMESPACE_ID,
  activeId: null as string | null,
  nodes: {} as Record<string, Record<string, unknown>>,
  ui: {} as Record<string, unknown>,
  patch: jest.fn(),
  refreshChildren: jest.fn(),
  remove: jest.fn(),
  restore: jest.fn(),
  refetchSmartFolderEntitlements: jest.fn(),
  refetchRssFolderLimits: jest.fn(),
  collapse: jest.fn(),
  activate: jest.fn(),
};

jest.mock('@/lib/request', () => ({
  http: { get: jest.fn() },
}));
jest.mock('@/hooks/useApp', () => ({
  __esModule: true,
  default: () => app,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  useLocation: () => ({ pathname: '/', state: null }),
}));
jest.mock('@/components/sonner', () => ({
  showActionToast: jest.fn(),
}));
jest.mock('@/page/resource/resourceNavigation', () => ({
  navigateToResource: jest.fn(),
  isReservedWorkspaceSegment: (segment?: string) =>
    segment === 'chat' || segment === 'invite-referral',
}));
jest.mock('@/page/sidebar/components/smart-folder', () => ({
  withSmartFolderChildSidebarAttrs: (resource: unknown) => resource,
}));
jest.mock('@/page/sidebar/store', () => ({
  useSidebarStore: Object.assign(
    (selector: (state: typeof mockSidebarState) => unknown) =>
      selector(mockSidebarState),
    { getState: () => mockSidebarState }
  ),
}));
jest.mock('@/page/sidebar/store/utils', () => ({
  getNodeChildrenParams: () => ({}),
  getNodeResourceSort: () => undefined,
}));
jest.mock('@/page/sidebar/utils', () => ({
  clearSidebarActiveKeyFromState: () => ({ changed: false, nextState: null }),
  locateSidebarResource: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/service/resource', () => ({
  fetchChildren: jest.fn().mockResolvedValue([]),
  fetchResource: jest.fn(),
  fetchSmartFolderChildren: jest.fn().mockResolvedValue([]),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mockGet = http.get as jest.Mock;

function configResponse(name: string) {
  return {
    resource: { id: FOLDER_ID, name: 'Feeds' },
    links: [{ id: FEED_A, index: 0, name, url: 'https://news.example.com' }],
  };
}

/** A sidebar row of an rss item, showing the feed it came from. */
function ItemRow() {
  const feedName = useRssItemFeedName(NAMESPACE_ID, {
    resourceType: 'rss_item',
    folderId: FOLDER_ID,
    attrs: { link_id: FEED_A },
  });
  return (
    <RssItemFeedBadge
      name={feedName}
      size="sidebar"
      fallback={<span data-testid="resource-icon" />}
    />
  );
}

function EventsProbe() {
  useSidebarEvents(NAMESPACE_ID);
  return null;
}

describe('useSidebarEvents resource location', () => {
  const locate = jest.requireMock('@/page/sidebar/utils')
    .locateSidebarResource as jest.Mock;
  let root: Root;

  beforeEach(async () => {
    locate.mockClear();
    mockSidebarState.activeId = 'doc-1';
    root = createRoot(document.createElement('div'));
    await act(async () => root.render(<EventsProbe />));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    mockSidebarState.activeId = null;
  });

  it('ignores the previous folder response after a second move', async () => {
    mockSidebarState.refreshChildren.mockClear();
    mockSidebarState.nodes = { 'doc-1': { parentId: 'folder-b' } };
    await act(async () => {
      app.fire('update_resource', { id: 'doc-1', parent_id: 'folder-b' });
      mockSidebarState.nodes['doc-1'] = { parentId: 'folder-a' };
      app.fire('update_resource', { id: 'doc-1', parent_id: 'folder-a' });
    });
    expect(mockSidebarState.refreshChildren.mock.calls).toEqual([
      ['folder-a', []],
    ]);
    mockSidebarState.nodes = {};
  });

  it('skips the sidebar move notification but still handles external edits', async () => {
    const fetch = jest.requireMock('@/service/resource')
      .fetchChildren as jest.Mock;
    fetch.mockClear();
    const delta = { id: 'doc-1', parent_id: 'target' };
    await act(async () =>
      app.fire('update_resource', delta, { sidebarSynced: true })
    );
    expect(fetch).not.toHaveBeenCalled();
    await act(async () => app.fire('update_resource', delta));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['first', 'doc-1', 'other'],
    ['doc-1', 'first'],
  ])(
    'discards a listing after a local drop or reorder starting with %s',
    async (...children) => {
      mockSidebarState.refreshChildren.mockClear();
      mockSidebarState.nodes = {
        target: { children: ['first', 'doc-1'] },
        'doc-1': { parentId: 'target' },
      };
      await act(async () => {
        app.fire('update_resource', { id: 'doc-1', parent_id: 'target' });
        mockSidebarState.nodes.target = { children };
      });
      expect(mockSidebarState.refreshChildren).not.toHaveBeenCalled();
      mockSidebarState.nodes = {};
    }
  );

  it('accepts only the latest listing even if the first request finishes first', async () => {
    const fetch = jest.requireMock('@/service/resource')
      .fetchChildren as jest.Mock;
    fetch
      .mockResolvedValueOnce([{ id: 'old' }])
      .mockResolvedValueOnce([{ id: 'new' }]);
    mockSidebarState.nodes = { target: { children: [] } };
    mockSidebarState.refreshChildren.mockClear();
    await act(async () => {
      app.fire('refresh_resource_children', 'target');
      app.fire('refresh_resource_children', 'target');
    });
    expect(mockSidebarState.refreshChildren.mock.calls).toEqual([
      ['target', [{ id: 'new' }]],
    ]);
    mockSidebarState.nodes = {};
  });

  it('still locates when refreshing a parent removes the old row', async () => {
    mockSidebarState.refreshChildren.mockImplementationOnce(() => {
      mockSidebarState.activeId = null;
    });
    await act(async () => {
      app.fire('scroll_to_resource', 'doc-1', 'old-parent');
    });
    expect(locate).toHaveBeenCalledWith('doc-1', {
      behavior: 'smooth',
      signal: expect.any(AbortSignal),
    });
  });

  it('ignores a late parent refresh after selecting another resource', async () => {
    await act(async () => {
      app.fire('scroll_to_resource', 'doc-1', 'parent');
      mockSidebarState.activeId = 'doc-2';
    });
    expect(locate).not.toHaveBeenCalled();
  });
});

describe('useSidebarEvents rss folder updates', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearRssFolderLinkNamesCache();
    mockGet.mockReset();
    mockSidebarState.nodes = {};
    mockSidebarState.ui = {};
    mockSidebarState.patch.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  function badges() {
    return Array.from(
      container.querySelectorAll('[data-testid="rss-feed-badge"]')
    ).map(node => node.textContent);
  }

  async function renderRows() {
    await act(async () => {
      root.render(
        <>
          <EventsProbe />
          <ItemRow />
        </>
      );
    });
  }

  // Wizard's `update_rss_folder_config` renames a feed and reports it as a
  // `refresh_resource`, so this path — not the config dialog — is what "rename
  // the Hacker News feed to HN" in chat goes through.
  it('refreshes item feed names when an agent renames an rss folder', async () => {
    mockGet.mockResolvedValue(configResponse('Hacker News'));
    await renderRows();
    expect(badges()).toEqual(['H']);

    mockGet.mockResolvedValue(configResponse('Nightly Digest'));
    await act(async () => {
      app.fire('refresh_resource', {
        id: FOLDER_ID,
        name: 'HN',
        parent_id: null,
        resource_type: 'rss_folder',
      });
    });

    // The row stays mounted, so nothing refetches unless the update says so.
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(badges()).toEqual(['N']);
    expect(mockSidebarState.patch).toHaveBeenCalledWith(
      FOLDER_ID,
      expect.objectContaining({ name: 'HN' })
    );
  });

  it('leaves memoised feed names alone when another resource is updated', async () => {
    mockGet.mockResolvedValue(configResponse('Hacker News'));
    await renderRows();
    expect(badges()).toEqual(['H']);

    await act(async () => {
      app.fire('refresh_resource', {
        id: 'doc-1',
        name: 'A renamed doc',
        parent_id: null,
        resource_type: 'doc',
      });
    });

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(badges()).toEqual(['H']);
  });
});

const deletedNode = {
  id: 'doc-1',
  parentId: 'folder-1',
  name: 'Deleted note',
  resourceType: 'link',
  spaceType: 'private',
  hasChildren: false,
  attrs: {},
  content: '',
  createdAt: '',
  updatedAt: '',
};

describe('useSidebarEvents delete undo restores the detail page', () => {
  let container: HTMLDivElement;
  let root: Root;
  const showActionToast = jest.requireMock('@/components/sonner')
    .showActionToast as jest.Mock;
  const navigateToResource = jest.requireMock(
    '@/page/resource/resourceNavigation'
  ).navigateToResource as jest.Mock;
  const locateSidebarResource = jest.requireMock('@/page/sidebar/utils')
    .locateSidebarResource as jest.Mock;

  beforeEach(async () => {
    showActionToast.mockClear();
    navigateToResource.mockClear();
    locateSidebarResource.mockClear();
    mockSidebarState.namespaceId = NAMESPACE_ID;
    mockSidebarState.nodes = { 'doc-1': { ...deletedNode } };
    mockSidebarState.ui = {};
    mockSidebarState.remove = jest.fn();
    mockSidebarState.restore = jest.fn(async (id: string) => {
      mockSidebarState.nodes[id] = { ...deletedNode };
      return id;
    });
    mockSidebarState.refetchSmartFolderEntitlements = jest.fn();
    mockSidebarState.refetchRssFolderLimits = jest.fn();
    mockSidebarState.collapse = jest.fn();
    mockSidebarState.activate = jest.fn();
    window.history.pushState({}, '', `/${NAMESPACE_ID}/doc-1`);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<EventsProbe />);
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function undoDelete() {
    const onAction = showActionToast.mock.calls.at(-1)?.[1]?.onAction as
      (() => void) | undefined;
    expect(onAction).toEqual(expect.any(Function));
    await act(async () => {
      await onAction?.();
    });
  }

  it('navigates back to the restored resource after deleting the current page', async () => {
    mockSidebarState.remove.mockReturnValue({
      nextId: 'doc-2',
      navigateToChat: false,
    });

    await act(async () => {
      app.fire('delete_resource', 'doc-1', 'folder-1', 'link');
    });
    window.history.pushState({}, '', `/${NAMESPACE_ID}/doc-2`);

    await undoDelete();

    expect(navigateToResource).toHaveBeenCalledWith(
      expect.any(Function),
      `/${NAMESPACE_ID}/doc-1`
    );
    expect(locateSidebarResource).toHaveBeenCalledWith('doc-1', {
      behavior: 'smooth',
      signal: expect.any(AbortSignal),
    });
  });

  it('opens the restored resource even if another page was showing', async () => {
    window.history.pushState({}, '', `/${NAMESPACE_ID}/folder-1`);
    mockSidebarState.remove.mockReturnValue({
      nextId: null,
      navigateToChat: false,
    });

    await act(async () => {
      app.fire('delete_resource', 'doc-1', 'folder-1', 'link');
    });

    await undoDelete();

    expect(navigateToResource).toHaveBeenCalledWith(
      expect.any(Function),
      `/${NAMESPACE_ID}/doc-1`
    );
    expect(locateSidebarResource).toHaveBeenCalledWith('doc-1', {
      behavior: 'smooth',
      signal: expect.any(AbortSignal),
    });
  });

  it('navigates back from chat after deleting the last visible resource', async () => {
    mockSidebarState.remove.mockReturnValue({
      nextId: null,
      navigateToChat: true,
    });

    await act(async () => {
      app.fire('delete_resource', 'doc-1', 'folder-1', 'link');
    });
    window.history.pushState({}, '', `/${NAMESPACE_ID}/chat`);

    await undoDelete();

    expect(navigateToResource).toHaveBeenCalledWith(
      expect.any(Function),
      `/${NAMESPACE_ID}/doc-1`
    );
    expect(locateSidebarResource).toHaveBeenCalledWith('doc-1', {
      behavior: 'smooth',
      signal: expect.any(AbortSignal),
    });
  });
});
