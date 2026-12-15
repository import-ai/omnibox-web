/** @jest-environment jsdom */

import posthog from 'posthog-js';
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { placeLoadingLinkInSidebar } from '@/page/sidebar/placeLoadingLink';

import ResourcePage from '.';

const mockUseResource = jest.fn();

jest.mock('posthog-js', () => ({ __loaded: true, capture: jest.fn() }));
jest.mock('react-router-dom', () => ({
  useParams: () => ({ namespace_id: 'namespace-a', resource_id: 'resource-a' }),
  useLocation: () => ({
    key: 'visit',
    pathname: '/namespace-a/resource-a',
    search: '',
  }),
}));

jest.mock('@/page/sidebar/placeLoadingLink', () => ({
  placeLoadingLinkInSidebar: jest.fn(),
}));
jest.mock('@/hooks/userResource', () => ({
  __esModule: true,
  default: () => mockUseResource(),
}));
jest.mock('./ResourceDetailView', () => ({
  __esModule: true,
  default: ({ resourceId }: { resourceId: string }) => (
    <div data-resource-id={resourceId} data-testid="resource-detail-view" />
  ),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('ResourcePage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.history.replaceState({}, '', '/namespace-a/resource-a');
    mockUseResource.mockReturnValue({
      app: {},
      editPage: false,
      forbidden: false,
      loading: false,
      namespaceId: 'namespace-a',
      notFound: false,
      onResource: jest.fn(),
      resource: null,
      resourceId: 'resource-a',
    });
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    jest.clearAllMocks();
  });

  it('waits for the displayed resource and only captures each displayed state once', async () => {
    const initial = mockUseResource();
    const render = async (overrides: Record<string, unknown>) => {
      mockUseResource.mockReturnValue({ ...initial, ...overrides });
      await act(async () =>
        root.render(
          <StrictMode>
            <ResourcePage />
          </StrictMode>
        )
      );
    };
    await render({ loading: true });
    await render({ resource: { id: 'previous', resource_type: 'doc' } });
    expect(posthog.capture).not.toHaveBeenCalled();
    const resource = {
      id: 'resource-a',
      resource_type: 'link',
      attrs: { url: 'https://github.com/example' },
    };
    await render({ resource });
    await render({ resource: { ...resource } });
    await render({ forbidden: true });
    await render({ notFound: true });
    expect(jest.mocked(posthog.capture).mock.calls).toEqual([
      [
        '$pageview',
        {
          page_id: 'resource_detail_page',
          page_name: '资源详情页',
          resource_id: 'resource-a',
          resource_type: 'link',
          content_type: 'github',
        },
      ],
      [
        '$pageview',
        {
          page_id: 'resource_access_denied_page',
          page_name: '资源无权限页',
          resource_id: 'resource-a',
        },
      ],
      [
        '$pageview',
        {
          page_id: 'resource_not_found_page',
          page_name: '资源不存在页',
          resource_id: 'resource-a',
        },
      ],
    ]);
  });

  it('adapts route resource data to the shared resource detail view', async () => {
    await act(async () => root.render(<ResourcePage />));

    const view = container.querySelector(
      '[data-testid="resource-detail-view"]'
    );
    expect(view?.getAttribute('data-resource-id')).toBe('resource-a');
    expect(placeLoadingLinkInSidebar).toHaveBeenCalledWith('namespace-a', null);
  });
});
