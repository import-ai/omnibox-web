/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { useCopilotStore } from '@/page/copilot/copilotStore';

import Chat from './index';

const mockParams = {
  conversation_id: 'conversation-a',
  namespace_id: 'namespace-a',
};

let mockCommentsOpen = false;
jest.mock('@/page/resource/comments/ResourceCommentsContext', () => ({
  useResourceCommentsPanel: () => ({
    panelOpen: mockCommentsOpen,
    setPanelElement: jest.fn(),
  }),
}));

jest.mock('@/page/resource/history/ResourceHistoryPanel', () => ({
  __esModule: true,
  default: ({ resourceId }: { resourceId: string }) => (
    <div data-history={resourceId} />
  ),
}));

jest.mock('react-router-dom', () => ({
  useParams: () => mockParams,
}));

jest.mock('@/components/ui/Sidebar', () => ({
  SidebarInset: ({
    children,
    className,
  }: {
    children: React.ReactNode;
    className?: string;
  }) => (
    <div className={className} data-testid="chat-shell">
      {children}
    </div>
  ),
}));

jest.mock('./ChatPage', () => ({
  __esModule: true,
  default: () => <div data-testid="route-chat-page" />,
}));

jest.mock('./header', () => ({
  __esModule: true,
  default: () => <div data-testid="chat-header" />,
}));

jest.mock('@/page/copilot/CopilotView', () => ({
  __esModule: true,
  default: () => <div data-testid="copilot-view" />,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('Chat', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockCommentsOpen = false;
    localStorage.clear();
    sessionStorage.clear();
    useCopilotStore.setState({
      workspaces: {},
      pendingExpandFromResource: {},
    });
    mockParams.conversation_id = 'conversation-a';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  it('keeps the route chat mounted while switching citation panels', async () => {
    const store = useCopilotStore.getState();
    store.showResourceBesideConversation(
      'namespace-a',
      'conversation-a',
      'resource-a'
    );
    await act(async () => root.render(<Chat />));
    const page = container.querySelector('[data-testid="route-chat-page"]');
    expect(page).not.toBeNull();

    act(() => store.showResourceHistory('namespace-a', 'resource-a'));
    expect(
      container.querySelector('[data-history="resource-a"]')
    ).not.toBeNull();
    expect(page?.closest('.hidden')).not.toBeNull();
    expect(container.contains(page)).toBe(true);

    mockCommentsOpen = true;
    await act(async () => root.render(<Chat />));
    expect(container.querySelector('.resource-comments-panel')).not.toBeNull();
    expect(container.querySelector('[data-history]')).toBeNull();

    mockCommentsOpen = false;
    act(() => store.showConversation('namespace-a', 'conversation-a'));
    expect(container.querySelector('.resource-comments-panel')).toBeNull();
    expect(container.querySelector('[data-testid="route-chat-page"]')).toBe(
      page
    );
    expect(page?.closest('.hidden')).toBeNull();
  });

  it('reuses the route conversation when the citation belongs to that conversation', async () => {
    const store = useCopilotStore.getState();
    store.showConversation('namespace-a', 'conversation-a');
    store.previewResource('namespace-a', 'Abcd1234Efgh5678');

    await act(async () => root.render(<Chat />));

    expect(
      container.querySelector('[data-testid="route-chat-page"]')
    ).not.toBeNull();
    expect(container.querySelector('[data-testid="copilot-view"]')).toBeNull();
  });

  it('unmounts the route conversation while another Copilot view is active', async () => {
    const store = useCopilotStore.getState();
    store.previewResource('namespace-a', 'Abcd1234Efgh5678');
    store.showHistory('namespace-a');

    await act(async () => root.render(<Chat />));

    expect(
      container.querySelector('[data-testid="route-chat-page"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="copilot-view"]')
    ).not.toBeNull();
  });

  it('uses the full-page chat layout while a resource expansion is committing', async () => {
    const store = useCopilotStore.getState();
    store.showResourceBesideConversation(
      'namespace-a',
      'conversation-a',
      'Abcd1234Efgh5678'
    );
    store.requestExpandFromResource('namespace-a');

    await act(async () => root.render(<Chat />));

    const shell = container.querySelector('[data-testid="chat-shell"]');
    expect(shell?.classList.contains('md:m-[8px]')).toBe(true);
    expect(shell?.classList.contains('md:h-full')).toBe(false);
  });

  it('renders chat home instead of a persisted citation view', async () => {
    mockParams.conversation_id = '';
    const store = useCopilotStore.getState();
    store.showConversation('namespace-a', 'conversation-a');
    store.previewResource('namespace-a', 'Abcd1234Efgh5678');

    await act(async () => root.render(<Chat />));

    expect(
      container.querySelector('[data-testid="route-chat-page"]')
    ).not.toBeNull();
    expect(container.querySelector('[data-testid="copilot-view"]')).toBeNull();
  });
});
