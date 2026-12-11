/** @jest-environment jsdom */
import type { ReactNode } from 'react';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { MarkdownAnchor } from './CitationMarkdownAnchor';

let mockParams: Record<string, string> = {};
let mockNamespaceId = 'ns';
let mockChatOnly = false;

jest.mock('react-router-dom', () => ({
  useParams: () => mockParams,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (s: string) => s }),
}));
jest.mock('@/page/chat/ChatRouteParamsContext', () => ({
  useChatRouteParams: () => ({ namespaceId: mockNamespaceId }),
}));
jest.mock('@/page/share/ShareChatOnlyContext', () => ({
  useShareChatOnly: () => mockChatOnly,
}));
jest.mock('@/page/chat/components/ChatResourceLink', () => ({
  ChatResourceLink: ({
    href,
    resourceId,
    children,
  }: {
    href: string;
    resourceId: string;
    children: ReactNode;
  }) => (
    <a data-testid="resource-link" href={href} data-resource-id={resourceId}>
      {children}
    </a>
  ),
}));
jest.mock('@/page/chat/useChatResourceNavigation', () => ({
  useChatResourceNavigation: () => ({ openResource: () => false }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const resourceId = 'Abcd1234Efgh5678';

describe('MarkdownAnchor resource links', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockParams = {};
    mockNamespaceId = 'ns';
    mockChatOnly = false;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = (href: string) => {
    act(() => {
      root.render(<MarkdownAnchor href={href}>resource title</MarkdownAnchor>);
    });
  };

  const findResourceLink = () =>
    container.querySelector<HTMLAnchorElement>('[data-testid="resource-link"]');

  it.each([
    `#resource-${resourceId}`,
    `#${resourceId}`,
    `resource-${resourceId}`,
    `./resource-${resourceId}`,
  ])('resolves %s to the workspace resource route', href => {
    render(href);

    expect(findResourceLink()?.getAttribute('href')).toBe(`/ns/${resourceId}`);
    expect(findResourceLink()?.dataset.resourceId).toBe(resourceId);
  });

  it.each([
    `#resource-${resourceId}`,
    `#${resourceId}`,
    `resource-${resourceId}`,
    `./resource-${resourceId}`,
  ])('resolves %s to the share resource route', href => {
    mockNamespaceId = '';
    mockParams = { share_id: 'Share123' };
    render(href);

    expect(findResourceLink()?.getAttribute('href')).toBe(
      `/s/Share123/${resourceId}`
    );
    expect(findResourceLink()?.dataset.resourceId).toBe(resourceId);
  });

  it('renders a bare resource link as plain text on a chat-only share', () => {
    mockChatOnly = true;
    render(`resource-${resourceId}`);

    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toBe('resource title');
  });

  it.each([
    'https://example.com/article',
    'resource-Abcd1234Efgh567',
    `resource-${resourceId}/child`,
  ])('keeps %s as an ordinary link', href => {
    render(href);

    expect(findResourceLink()).toBeNull();
    expect(container.querySelector('a')?.getAttribute('href')).toBe(href);
  });
});
