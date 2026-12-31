/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import type { Resource } from '@/interface';
import { http } from '@/lib/request';
import { RssItemFeedBadge } from '@/page/sidebar/components/rss-folder/RssItemFeedBadge';
import {
  clearRssFolderLinkNamesCache,
  useRssItemFeedName,
} from '@/page/sidebar/components/rss-folder/useRssFolderLinkNames';
import type { SidebarStore } from '@/page/sidebar/store';
import { buildBaseActions } from '@/page/sidebar/store/actions/base';
import { buildNavigationActions } from '@/page/sidebar/store/actions/navigation';
import {
  fetchChildren,
  fetchResource,
  fetchResourcesByIds,
} from '@/service/resource';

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
  isSmartFolderChildResource: () => false,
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
  ...jest.requireActual('@/page/sidebar/store/utils'),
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
  fetchResourcesByIds: jest.fn(),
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

describe('useSidebarEvents resource updates', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearRssFolderLinkNamesCache();
    mockGet.mockReset();
    jest.mocked(fetchChildren).mockReset().mockResolvedValue([]);
    mockSidebarState.nodes = {};
    mockSidebarState.ui = {};
    mockSidebarState.patch.mockClear();
    mockSidebarState.refreshChildren.mockReset();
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

  function refreshMove(...otherParents: string[]) {
    const options = {
      refreshingParents: new Set(['from', 'to', ...otherParents]),
    };
    for (const id of options.refreshingParents) {
      app.fire('refresh_resource_children', id, options);
    }
  }

  async function renderExpandedFolder() {
    const state = mockSidebarState as unknown as SidebarStore;
    const { refreshChildren } = buildBaseActions(update => update(state));
    mockSidebarState.refreshChildren.mockImplementation(refreshChildren);
    mockSidebarState.nodes = {
      from: { id: 'from', children: ['folder'] },
      to: { id: 'to', children: [] },
      folder: { id: 'folder', parentId: 'from', children: ['doc'] },
      doc: { id: 'doc', parentId: 'folder', children: [] },
    };
    state.activeId = 'doc';
    state.ui.folder = { loaded: true, expanded: true, loading: false };
    await act(async () => root.render(<EventsProbe />));
    return state;
  }

  const moved = {
    id: 'folder',
    parent_id: 'to',
    resource_type: 'folder',
    has_children: true,
  } as Resource;

  it.each(['from', 'to'])(
    'keeps the active descendant when %s responds first during a folder move',
    async first => {
      const state = await renderExpandedFolder();
      let finish!: () => void;
      const pending = new Promise<void>(resolve => {
        finish = resolve;
      });
      const load = async (_namespace: string, id: string) => {
        if (id !== first) await pending;
        return id === 'to' ? [moved] : [];
      };
      jest
        .mocked(fetchChildren)
        .mockImplementationOnce(load)
        .mockImplementationOnce(load);
      await act(async () => refreshMove());
      expect(state.activeId).toBe('doc');
      await act(async () => finish());
      expect(state.nodes.from.children).toEqual([]);
      expect(state.nodes.to.children).toEqual(['folder']);
      expect(state.nodes.folder.children).toEqual(['doc']);
      expect(state.nodes.doc.parentId).toBe('folder');
      expect(state.ui.folder.expanded).toBe(true);
      expect(state.activeId).toBe('doc');
    }
  );

  it('removes a moved folder from its source before the destination is expanded', async () => {
    const state = await renderExpandedFolder();
    delete state.nodes.to;
    jest
      .mocked(fetchChildren)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([moved]);
    await act(async () => refreshMove());
    expect(state.nodes.from.children).toEqual([]);

    mockSidebarState.nodes.to ??= { id: 'to', children: [] };
    state.autoExpandedKeys = {};
    jest.mocked(fetchChildren).mockResolvedValueOnce([moved]);
    const navigation = buildNavigationActions(
      update => update(state),
      () => state
    );
    await navigation.expand('to');
    expect(state.nodes.from.children).toEqual([]);
    expect(state.nodes.to.children).toEqual(['folder']);
    expect(state.nodes.folder.parentId).toBe('to');
    expect(state.nodes.folder.children).toEqual(['doc']);
    expect(state.ui.folder.expanded).toBe(true);
    expect(state.activeId).toBe('doc');
  });

  it('keeps a newer destination refresh when the source finishes late', async () => {
    const state = await renderExpandedFolder();
    let finish!: (children: Resource[]) => void;
    const source = new Promise<Resource[]>(resolve => {
      finish = resolve;
    });
    jest
      .mocked(fetchChildren)
      .mockReturnValueOnce(source)
      .mockResolvedValueOnce([moved])
      .mockResolvedValueOnce([moved, { ...moved, id: 'new' }]);
    await act(async () => refreshMove());
    await act(async () => app.fire('refresh_resource_children', 'to'));
    expect(state.nodes.to.children).toEqual(['folder', 'new']);
    await act(async () =>
      finish([{ ...moved, id: 'other', parent_id: 'from' }])
    );
    expect(state.nodes.from.children).toEqual(['other']);
    expect(state.nodes.to.children).toEqual(['folder', 'new']);
  });

  it('keeps a moving subtree when a newer source refresh arrives before the destination', async () => {
    const state = await renderExpandedFolder();
    let finish!: (children: Resource[]) => void;
    const destination = new Promise<Resource[]>(resolve => {
      finish = resolve;
    });
    jest
      .mocked(fetchChildren)
      .mockResolvedValueOnce([])
      .mockReturnValueOnce(destination)
      .mockResolvedValueOnce([{ ...moved, id: 'new', parent_id: 'from' }]);
    await act(async () => refreshMove());
    await act(async () => app.fire('refresh_resource_children', 'from'));
    await act(async () => finish([moved]));
    expect(state.nodes.from.children).toEqual(['new']);
    expect(state.nodes.to.children).toEqual(['folder']);
    expect(state.nodes.folder.children).toEqual(['doc']);
    expect(state.activeId).toBe('doc');
  });

  it('locates a cached descendant after a move into an unloaded space', async () => {
    const state = await renderExpandedFolder();
    delete state.nodes.to;
    state.autoExpandedKeys = {};
    state.rootIds = { private: 'from', teamspace: 'root' };
    mockSidebarState.nodes.root = {
      id: 'root',
      children: [],
      spaceType: 'teamspace',
    };
    jest
      .mocked(fetchChildren)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ ...moved, space_type: 'teamspace' }]);
    await act(async () => refreshMove());
    expect(state.nodes.doc.spaceType).toBe('teamspace');
    jest.mocked(fetchResource).mockResolvedValueOnce({
      id: 'doc',
      space_type: 'teamspace',
      path: ['root', 'to', 'folder'].map(id => ({ id, name: id })),
    } as Resource);
    jest
      .mocked(fetchResourcesByIds)
      .mockResolvedValueOnce([
        { ...moved, id: 'to', parent_id: 'root', has_children: false },
      ]);
    const navigation = buildNavigationActions(
      update => update(state),
      () => state
    );
    state.expand = jest.fn();
    await navigation.expandPathTo('doc');
    expect(state.nodes.to.children).toEqual(['folder']);
    expect(state.nodes.root.children).toEqual(['to']);
  });

  it('preserves both expanded subtrees when a destination is also a source', async () => {
    const state = await renderExpandedFolder();
    state.nodes.to.children = ['second'];
    mockSidebarState.nodes.second = {
      id: 'second',
      parentId: 'to',
      children: ['note'],
    };
    mockSidebarState.nodes.note = {
      id: 'note',
      parentId: 'second',
      children: [],
    };
    mockSidebarState.nodes.last = { id: 'last', children: [] };
    state.ui.second = { ...state.ui.folder };
    jest
      .mocked(fetchChildren)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([moved])
      .mockResolvedValueOnce([{ ...moved, id: 'second', parent_id: 'last' }]);
    await act(async () => refreshMove('last'));
    expect(state.nodes.from.children).toEqual([]);
    expect(state.nodes.to.children).toEqual(['folder']);
    expect(state.nodes.last.children).toEqual(['second']);
    expect(state.nodes.folder.children).toEqual(['doc']);
    expect(state.nodes.second.children).toEqual(['note']);
    expect(state.ui.folder.expanded).toBe(true);
    expect(state.ui.second.expanded).toBe(true);
    expect(state.activeId).toBe('doc');
  });

  it('keeps the subtree but applies unrelated additions if the destination fails', async () => {
    const state = await renderExpandedFolder();
    mockSidebarState.nodes.other = { id: 'other', children: [] };
    jest
      .mocked(fetchChildren)
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([{ id: 'new', parent_id: 'other' } as Resource]);
    await act(async () => refreshMove('other'));
    expect(state.nodes.other.children).toEqual(['new']);
    expect(state.nodes.folder.children).toEqual(['doc']);
    expect(state.activeId).toBe('doc');
  });

  it('reloads each parent once when the same move also updates the resource', async () => {
    jest.mocked(fetchChildren).mockClear();
    jest.mocked(fetchResource).mockResolvedValue({
      id: 'doc',
      parent_id: 'to',
      name: 'Moved',
    } as Awaited<ReturnType<typeof fetchResource>>);
    await act(async () => root.render(<EventsProbe />));
    await act(async () => {
      refreshMove();
      app.fire('update_resource', 'doc', {
        refreshingParents: new Set(['from', 'to']),
      });
    });
    const parents = () =>
      jest.mocked(fetchChildren).mock.calls.map(args => args[1]);
    expect(parents()).toEqual(['from', 'to']);
    expect(mockSidebarState.patch).toHaveBeenCalledWith(
      'doc',
      expect.objectContaining({ name: 'Moved' })
    );
    await act(async () => app.fire('update_resource', 'doc'));
    expect(parents()).toEqual(['from', 'to', 'to']);
  });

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
    });
  });
});
