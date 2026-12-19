/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { captureBusiness } from '@/lib/businessEvents';
import { http } from '@/lib/request';
import { clearRssFolderLinkNamesCache } from '@/page/sidebar/components/rss-folder/useRssFolderLinkNames';

import Folder from './index';

jest.mock('@/lib/businessEvents', () => ({
  captureBusiness: jest.fn(() => ({ uuid: 'scroll-event' })),
}));
jest.mock('@/lib/request', () => ({
  http: { get: jest.fn() },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { t: (key: string) => key, language: 'en' },
  }),
}));
jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
}));
const mockListeners: Record<string, Array<(...args: unknown[]) => void>> = {};

const mockApp = {
  fire: jest.fn(),
  on: jest.fn((event: string, cb: (...args: unknown[]) => void) => {
    mockListeners[event] = mockListeners[event] || [];
    mockListeners[event].push(cb);
    return () => {
      mockListeners[event] = (mockListeners[event] || []).filter(
        listener => listener !== cb
      );
    };
  }),
};

jest.mock('@/hooks/useApp', () => ({
  __esModule: true,
  default: () => mockApp,
}));
jest.mock('@/assets/icons/ResourceIcon', () => ({
  __esModule: true,
  default: () => <svg data-testid="resource-icon" />,
}));
jest.mock('@/components/loading', () => ({
  __esModule: true,
  default: ({ label }: { label?: string }) => (
    <div data-testid="loading">{label}</div>
  ),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const mockGet = http.get as jest.Mock;

const NAMESPACE_ID = 'ns-1';
const FOLDER_ID = 'rss-folder-1';
const CONFIG_URL = `/namespaces/${NAMESPACE_ID}/rss-folders/${FOLDER_ID}/config`;
const FEED_A = 'link-a';
const FEED_B = 'link-b';

function rssItem(id: string, name: string, attrs: Record<string, unknown>) {
  return {
    id,
    name,
    resource_type: 'rss_item',
    attrs,
    content: '',
    has_children: false,
    created_at: '2026-05-04T09:08:07.000Z',
    updated_at: '2026-05-04T09:08:07.000Z',
  };
}

/**
 * Answers the children request with `items` and the rss config request with
 * `links`, whatever order the component asks in.
 */
function respondWith(
  items: unknown[],
  links: Array<{ id: string; name: string }>
) {
  mockGet.mockImplementation((url: string) => {
    if (url === CONFIG_URL) {
      return Promise.resolve({
        resource: { id: FOLDER_ID, name: 'Feeds' },
        links: links.map((link, index) => ({
          ...link,
          index,
          url: `https://example.com/${link.id}`,
        })),
      });
    }
    return Promise.resolve(items);
  });
}

describe('Folder rss item rows', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    clearRssFolderLinkNamesCache();
    mockGet.mockReset();
    jest.mocked(captureBusiness).mockClear();
    Object.keys(mockListeners).forEach(key => {
      delete mockListeners[key];
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  async function renderFolder(rssFeedNames = true, emptyText?: string) {
    await act(async () => {
      root.render(
        <Folder
          resourceId={FOLDER_ID}
          apiPrefix={`/namespaces/${NAMESPACE_ID}/resources`}
          namespaceId={NAMESPACE_ID}
          navigationPrefix={`/${NAMESPACE_ID}`}
          rssFeedNames={rssFeedNames}
          emptyText={emptyText}
        />
      );
    });
  }

  function badges() {
    return Array.from(
      container.querySelectorAll('[data-testid="rss-feed-badge"]')
    ).map(node => node.textContent);
  }

  function feedNames() {
    return Array.from(
      container.querySelectorAll('[data-testid="rss-feed-name"]')
    ).map(node => node.textContent);
  }

  function configRequests() {
    return mockGet.mock.calls.filter(([url]) => url === CONFIG_URL);
  }

  it('badges a row with its feed initial and names the feed after the date', async () => {
    respondWith(
      [rssItem('item-1', 'An article', { link_id: FEED_A })],
      [{ id: FEED_A, name: 'hacker news' }]
    );

    await renderFolder();

    expect(badges()).toEqual(['H']);
    expect(feedNames()).toEqual(['hacker news']);
    // The name follows the date inside the same meta line.
    expect(
      container.querySelector('[data-testid="rss-feed-name"]')?.parentElement
        ?.textContent
    ).toBe('2026-05-04 09:08:07hacker news');
    expect(container.querySelector('[data-testid="resource-icon"]')).toBeNull();
  });

  it('truncates long item titles so they stay inside the list pane', async () => {
    respondWith(
      [
        rssItem(
          'item-1',
          'A very long shared article title that should ellipsize',
          { link_id: FEED_A }
        ),
      ],
      [{ id: FEED_A, name: 'hacker news' }]
    );

    await renderFolder();

    const title = container.querySelector('h3');
    expect(title?.className).toContain('truncate');
    expect(title?.className).toContain('min-w-0');
    expect(title?.className).toContain('flex-1');
  });

  it('gives items of two feeds in one folder different initials', async () => {
    respondWith(
      [
        rssItem('item-1', 'From alpha', { link_id: FEED_A }),
        rssItem('item-2', 'From beta', { link_id: FEED_B }),
      ],
      [
        { id: FEED_A, name: 'Alpha Weekly' },
        { id: FEED_B, name: 'beta digest' },
      ]
    );

    await renderFolder();

    expect(badges()).toEqual(['A', 'B']);
    expect(feedNames()).toEqual(['Alpha Weekly', 'beta digest']);
  });

  it.each([
    ['a retired link', { link_id: 'gone' }, [{ id: FEED_A, name: 'Alpha' }]],
    ['no link id', {}, [{ id: FEED_A, name: 'Alpha' }]],
    ['an unnamed feed', { link_id: FEED_A }, [{ id: FEED_A, name: '' }]],
  ])(
    'falls back to the resource icon and shows no name for %s',
    async (_label, attrs, links) => {
      respondWith([rssItem('item-1', 'An article', attrs)], links);

      await renderFolder();

      expect(badges()).toEqual([]);
      expect(feedNames()).toEqual([]);
      expect(
        container.querySelector('[data-testid="resource-icon"]')
      ).not.toBeNull();
    }
  );

  it('reads the folder config once for the whole listing', async () => {
    respondWith(
      Array.from({ length: 10 }, (_, index) =>
        rssItem(`item-${index}`, `Article ${index}`, { link_id: FEED_A })
      ),
      [{ id: FEED_A, name: 'Alpha Weekly' }]
    );

    await renderFolder();

    expect(badges()).toHaveLength(10);
    expect(configRequests()).toHaveLength(1);
  });

  it('never asks for a config where feed names are not available', async () => {
    respondWith(
      [rssItem('item-1', 'An article', { link_id: FEED_A })],
      [{ id: FEED_A, name: 'Alpha Weekly' }]
    );

    await renderFolder(false);

    expect(configRequests()).toHaveLength(0);
    expect(badges()).toEqual([]);
    expect(feedNames()).toEqual([]);
    expect(
      container.querySelector('[data-testid="resource-icon"]')
    ).not.toBeNull();
  });

  it('keeps the empty state hidden until the initial sync settles', async () => {
    jest.useFakeTimers();
    let configCalls = 0;
    let childrenCalls = 0;
    mockGet.mockImplementation((url: string) => {
      if (url === CONFIG_URL) {
        configCalls += 1;
        return Promise.resolve({
          resource: { id: FOLDER_ID, name: 'Feeds' },
          links: [],
          initial_sync_status: configCalls === 1 ? 'pending' : 'succeeded',
        });
      }
      childrenCalls += 1;
      return Promise.resolve([]);
    });

    await renderFolder(true, 'rss_folder.empty');

    expect(container.textContent).toContain('rss_folder.loading');
    expect(container.textContent).not.toContain('rss_folder.empty');

    await act(async () => {
      jest.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    await act(async () => undefined);

    expect(container.textContent).not.toContain('rss_folder.loading');
    expect(container.textContent).toContain('rss_folder.empty');
    expect(childrenCalls).toBe(2);
  });

  it('refreshes children when a failed sync later succeeds', async () => {
    jest.useFakeTimers();
    let configCalls = 0;
    let childrenCalls = 0;
    mockGet.mockImplementation((url: string) => {
      if (url === CONFIG_URL) {
        configCalls += 1;
        return Promise.resolve({
          resource: { id: FOLDER_ID, name: 'Feeds' },
          links: [],
          initial_sync_status: configCalls === 1 ? 'failed' : 'succeeded',
        });
      }
      childrenCalls += 1;
      return Promise.resolve([]);
    });

    await renderFolder(true, 'rss_folder.empty');

    expect(container.textContent).toContain('rss_folder.load_failed');

    await act(async () => {
      jest.advanceTimersByTime(30_000);
      await Promise.resolve();
    });
    await act(async () => undefined);

    expect(container.textContent).toContain('rss_folder.empty');
    expect(childrenCalls).toBe(2);
  });

  it.each([
    ['pending', 'rss_folder.loading'],
    ['failed', 'rss_folder.load_failed'],
  ])(
    'shows %s sync status without hiding items that already loaded',
    async (status, message) => {
      mockGet.mockImplementation((url: string) =>
        Promise.resolve(
          url === CONFIG_URL
            ? {
                resource: { id: FOLDER_ID, name: 'Feeds' },
                links: [{ id: FEED_A, name: 'Alpha Weekly' }],
                initial_sync_status: status,
              }
            : [rssItem('item-1', 'Already synced', { link_id: FEED_A })]
        )
      );

      await renderFolder();

      expect(container.textContent).toContain('Already synced');
      expect(container.textContent).toContain(message);
    }
  );
});

function fireApp(event: string, ...args: unknown[]) {
  (mockListeners[event] || []).forEach(cb => cb(...args));
}

function fileItem(id: string, name: string) {
  return {
    id,
    name,
    resource_type: 'link',
    attrs: {},
    content: '',
    has_children: false,
    created_at: '2026-05-04T09:08:07.000Z',
    updated_at: '2026-05-04T09:08:07.000Z',
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function pageItems(prefix: string, start = 0, count = 10) {
  return Array.from({ length: count }, (_, index) =>
    fileItem(`${prefix}-${start + index}`, `${prefix} ${start + index}`)
  );
}

function childRequests(folderId: string, offset?: number) {
  return mockGet.mock.calls.filter(([url]) => {
    const requestUrl = String(url);
    if (!requestUrl.includes(`/${folderId}/children?`)) return false;
    return offset === undefined || requestUrl.includes(`offset=${offset}&`);
  });
}

describe('Folder paged loading', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockGet.mockReset();
    jest.mocked(captureBusiness).mockClear();
    Object.keys(mockListeners).forEach(key => {
      delete mockListeners[key];
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderFolder(resourceId = FOLDER_ID) {
    await act(async () => {
      root.render(
        <Folder
          resourceId={resourceId}
          apiPrefix={`/namespaces/${NAMESPACE_ID}/resources`}
          namespaceId={NAMESPACE_ID}
          navigationPrefix={`/${NAMESPACE_ID}`}
        />
      );
    });
  }

  function fireBottom(resourceId = FOLDER_ID, namespaceId = NAMESPACE_ID) {
    fireApp('scroll-to-bottom', { namespaceId, resourceId });
  }

  function rowCount(name: string) {
    return Array.from(container.querySelectorAll('h3')).filter(
      node => node.textContent === name
    ).length;
  }

  it('does not request another page while the first page is loading', async () => {
    const initial = deferred<unknown[]>();
    mockGet.mockReturnValueOnce(initial.promise);

    await renderFolder();
    await act(async () => fireBottom());

    expect(childRequests(FOLDER_ID)).toHaveLength(1);

    expect(captureBusiness).not.toHaveBeenCalled();
    await act(async () => initial.resolve(pageItems('Item')));
  });

  it('coalesces repeated bottom events into one page request', async () => {
    const nextPage = deferred<unknown[]>();
    mockGet.mockImplementation((url: string) =>
      String(url).includes('offset=10&')
        ? nextPage.promise
        : Promise.resolve(pageItems('Item'))
    );

    await renderFolder();
    await act(async () => {
      fireBottom();
      fireBottom();
    });

    expect(childRequests(FOLDER_ID, 10)).toHaveLength(1);

    expect(captureBusiness).toHaveBeenCalledTimes(1);
    expect(captureBusiness).toHaveBeenCalledWith('list_load_more', {
      list_id: 'folder_children',
      trigger: 'scroll',
    });
    expect(childRequests(FOLDER_ID, 10)[0][1].posthogEventId).toBe(
      'scroll-event'
    );
    await act(async () => nextPage.resolve(pageItems('Item', 10)));
  });

  it('leaves the load more button with its own click and skips exhausted pages', async () => {
    mockGet.mockImplementation((url: string) =>
      Promise.resolve(url.includes('offset=10&') ? [] : pageItems('Item'))
    );
    await renderFolder();
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>(
          '[data-product-button="folder_load_more"]'
        )!
        .click();
    });
    await act(async () => fireBottom());
    expect(childRequests(FOLDER_ID, 10)).toHaveLength(1);
    expect(childRequests(FOLDER_ID, 10)[0][1]).not.toHaveProperty(
      'posthogEventId'
    );
    expect(captureBusiness).not.toHaveBeenCalled();
  });

  it('isolates bottom events and stale responses after switching folders', async () => {
    const stalePage = deferred<unknown[]>();
    const nextInitial = deferred<unknown[]>();
    const nextFolderId = 'folder-2';
    mockGet.mockImplementation((url: string) => {
      const requestUrl = String(url);
      if (
        requestUrl.includes(`/${FOLDER_ID}/children?`) &&
        requestUrl.includes('offset=10&')
      ) {
        return stalePage.promise;
      }
      if (
        requestUrl.includes(`/${nextFolderId}/children?`) &&
        requestUrl.includes('offset=0&')
      ) {
        return nextInitial.promise;
      }
      return Promise.resolve(pageItems('Old'));
    });

    await renderFolder();
    await act(async () => fireBottom());
    await renderFolder(nextFolderId);
    await act(async () => fireBottom(nextFolderId));

    expect(childRequests(nextFolderId, 10)).toHaveLength(0);

    await act(async () => nextInitial.resolve(pageItems('New')));
    expect(container.textContent).toContain('New 0');
    expect(container.textContent).not.toContain('Old 10');

    await act(async () => stalePage.resolve(pageItems('Old', 10)));
    expect(container.textContent).toContain('New 0');
    expect(container.textContent).not.toContain('Old 10');
  });

  it('does not let a stale response release the new folder lock', async () => {
    const stalePage = deferred<unknown[]>();
    const nextInitial = deferred<unknown[]>();
    const nextFolderId = 'folder-2';
    mockGet.mockImplementation((url: string) => {
      const requestUrl = String(url);
      if (
        requestUrl.includes(`/${FOLDER_ID}/children?`) &&
        requestUrl.includes('offset=10&')
      ) {
        return stalePage.promise;
      }
      if (
        requestUrl.includes(`/${nextFolderId}/children?`) &&
        requestUrl.includes('offset=0&')
      ) {
        return nextInitial.promise;
      }
      return Promise.resolve(pageItems('Old'));
    });

    await renderFolder();
    await act(async () => fireBottom());
    await renderFolder(nextFolderId);
    await act(async () => stalePage.resolve(pageItems('Old', 10)));
    await act(async () => fireBottom(nextFolderId));

    expect(childRequests(nextFolderId, 10)).toHaveLength(0);

    await act(async () => nextInitial.resolve(pageItems('New')));
  });

  it('ignores bottom events for another list context', async () => {
    mockGet.mockResolvedValue(pageItems('Item'));

    await renderFolder();
    await act(async () => fireBottom('other-folder'));

    expect(childRequests(FOLDER_ID, 10)).toHaveLength(0);
  });

  it('deduplicates resource IDs without ending pagination early', async () => {
    mockGet.mockImplementation((url: string) => {
      if (String(url).includes('offset=10&')) {
        return Promise.resolve(
          pageItems('Item', 8, 10).map((item, index) =>
            index < 2
              ? fileItem(`Item-${index + 8}`, `Item ${index + 8}`)
              : item
          )
        );
      }
      return Promise.resolve(pageItems('Item'));
    });

    await renderFolder();
    await act(async () => fireBottom());

    expect(rowCount('Item 8')).toBe(1);
    expect(rowCount('Item 9')).toBe(1);
    expect(container.textContent).toContain('load_more');
  });

  it('keeps the original offset retryable after a page request fails', async () => {
    const failedPage = deferred<unknown[]>();
    mockGet.mockImplementation((url: string) =>
      String(url).includes('offset=10&')
        ? failedPage.promise
        : Promise.resolve(pageItems('Item'))
    );

    await renderFolder();
    await act(async () => fireBottom());
    await act(async () => {
      failedPage.reject(new Error('network error'));
    });

    mockGet.mockImplementation((url: string) =>
      String(url).includes('offset=10&')
        ? Promise.resolve(pageItems('Item', 10))
        : Promise.resolve(pageItems('Item'))
    );
    await act(async () => fireBottom());

    expect(childRequests(FOLDER_ID, 10)).toHaveLength(2);
  });
});

describe('Folder sidebar delete refresh', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockGet.mockReset();
    jest.mocked(captureBusiness).mockClear();
    Object.keys(mockListeners).forEach(key => {
      delete mockListeners[key];
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderRegularFolder() {
    mockGet.mockResolvedValue([
      fileItem('item-1', 'Kept note'),
      fileItem('item-2', 'Deleted note'),
    ]);
    await act(async () => {
      root.render(
        <Folder
          resourceId={FOLDER_ID}
          apiPrefix={`/namespaces/${NAMESPACE_ID}/resources`}
          namespaceId={NAMESPACE_ID}
          navigationPrefix={`/${NAMESPACE_ID}`}
        />
      );
    });
  }

  it('removes a child after a sidebar delete_resource event', async () => {
    await renderRegularFolder();

    expect(container.textContent).toContain('Kept note');
    expect(container.textContent).toContain('Deleted note');

    await act(async () => {
      fireApp('delete_resource', 'item-2', FOLDER_ID);
    });

    expect(container.textContent).toContain('Kept note');
    expect(container.textContent).not.toContain('Deleted note');
  });

  it('ignores deletes from another folder', async () => {
    await renderRegularFolder();

    await act(async () => {
      fireApp('delete_resource', 'other-item', 'other-folder');
    });

    expect(container.textContent).toContain('Kept note');
    expect(container.textContent).toContain('Deleted note');
  });

  it('puts a restored child back into the listing', async () => {
    await renderRegularFolder();

    await act(async () => {
      fireApp('delete_resource', 'item-2', FOLDER_ID);
    });
    expect(container.textContent).not.toContain('Deleted note');

    await act(async () => {
      fireApp('restore_resource', {
        id: 'item-2',
        parent_id: FOLDER_ID,
        name: 'Deleted note',
        resource_type: 'link',
        has_children: false,
        attrs: {},
        content: '',
        created_at: '2026-05-04T09:08:07.000Z',
        updated_at: '2026-05-04T09:08:07.000Z',
      });
    });

    expect(container.textContent).toContain('Deleted note');
    expect(container.textContent).toContain('Kept note');
  });
});
