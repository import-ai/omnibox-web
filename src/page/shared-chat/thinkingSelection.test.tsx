/** @jest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { http } from '@/lib/request';
import { ChatMode, SendMessageParams } from '@/page/chat/chat-input/types';
import { ask } from '@/page/chat/conversation/utils';

import SharedChatConversationPage from './SharedChatConversationPage';
import SharedChatHomePage from './SharedChatHomePage';

let mockSend: (params: SendMessageParams) => Promise<void>;
let mockEdit: (id: string, content: string) => Promise<void>;
let mockRegenerate: (id: string) => Promise<void>;
let mockIsGenerating: boolean | undefined;
const mockNavigate = jest.fn();
const mockStream = () => ({
  start: jest.fn().mockResolvedValue(undefined),
  cancel: jest.fn(),
  destroy: jest.fn(),
});
jest.mock('react-router-dom', () => ({
  useParams: () => ({ share_id: 'share', conversation_id: 'conversation' }),
  useNavigate: () => mockNavigate,
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
jest.mock('@/components/resourcePicker', () => ({
  ShareResourcePicker: () => null,
}));
jest.mock('@/components/typewriter', () => ({ Typewriter: () => null }));
jest.mock('@/lib/utils', () => ({ setDocumentTitle: jest.fn() }));
jest.mock('@/lib/wizardLang', () => ({ getWizardLang: () => 'English' }));
jest.mock('@/lib/request', () => ({
  http: { post: jest.fn(), get: jest.fn() },
}));
jest.mock('@/page/chat/utils', () => ({ getGreeting: () => 'afternoon' }));
jest.mock('@/page/share', () => ({
  useShareContext: () => ({
    selectedResources: [],
    setSelectedResources: jest.fn(),
    mode: 'ask',
  }),
}));
jest.mock('@/page/chat/chat-input', () => ({
  __esModule: true,
  default: ({
    sendMessage,
    proUnsupported,
  }: {
    sendMessage: typeof mockSend;
    proUnsupported?: boolean;
  }) => {
    expect(proUnsupported).toBeUndefined();
    mockSend = sendMessage;
    return null;
  },
}));
jest.mock('@/page/chat/conversation/Scrollbar', () => ({
  __esModule: true,
  default: ({ children }: { children: unknown }) => children,
}));
jest.mock('@/page/chat/messages', () => ({
  Messages: ({
    onEdit,
    onRegenerate,
    isGenerating,
  }: {
    onEdit: typeof mockEdit;
    onRegenerate: typeof mockRegenerate;
    isGenerating: boolean;
  }) => {
    mockEdit = onEdit;
    mockRegenerate = onRegenerate;
    mockIsGenerating = isGenerating;
    return null;
  },
}));
jest.mock('@/page/chat/messages/MessageIndex', () => ({
  MessageIndex: () => null,
}));
jest.mock('@/page/chat/core/messageOperator.ts', () => ({
  createMessageOperator: () => ({ getParent: () => 'user' }),
}));
jest.mock('@/page/chat/conversation/utils.ts', () => ({
  ask: jest.fn(() => mockStream()),
  resumeStream: () => mockStream(),
  stopStream: jest.fn(),
  isTerminalMessageStatus: () => true,
  extractOriginalMessageSettings: () => ({
    originalTools: [],
    originalContext: [],
    originalLang: 'English',
    originalEnableThinking: false,
  }),
}));
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

it('preserves shared home selection, ongoing selection, and original edit/regenerate strength', async () => {
  sessionStorage.clear();
  const container = document.createElement('div');
  let root = createRoot(container);
  const params: SendMessageParams = {
    query: 'Hi',
    tools: [],
    selectedResources: [],
    mode: ChatMode.ASK,
    edition: 'pro',
    level: 'max',
  };
  (http.post as jest.Mock).mockResolvedValue({ id: 'conversation' });
  (http.get as jest.Mock).mockResolvedValue({
    id: 'conversation',
    current_node: 'user',
    mapping: {
      user: {
        id: 'user',
        parent_id: '',
        children: [],
        message: { role: 'user', content: 'Hi' },
        attrs: { edition: 'pro', level: 'max' },
      },
    },
  });
  try {
    await act(async () => root.render(<SharedChatHomePage />));
    await act(async () =>
      mockSend({ ...params, posthogEventId: 'original-send' })
    );
    expect(jest.mocked(http.post).mock.calls.at(-1)?.[2]).toEqual({
      posthogEventId: 'original-send',
      chatDisplay: { requestId: undefined },
    });
    expect(
      JSON.parse(sessionStorage.getItem('shared-chat-create-payload')!)
    ).toMatchObject({
      edition: 'pro',
      level: 'max',
      posthogEventId: 'original-send',
    });
    expect(mockNavigate).toHaveBeenCalledWith('/s/share/chat/conversation');
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<SharedChatConversationPage />));
    expect(jest.mocked(ask).mock.calls.at(-1)?.[21]?.posthogEventId).toBe(
      'original-send'
    );
    expect(jest.mocked(ask).mock.calls.at(-1)?.slice(19, 21)).toEqual([
      'pro',
      'max',
    ]);
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<SharedChatConversationPage />));
    await act(async () =>
      mockSend({ ...params, edition: 'basic', level: 'low' })
    );
    expect(jest.mocked(ask).mock.calls.at(-1)?.slice(19, 21)).toEqual([
      'basic',
      'low',
    ]);
    expect(
      jest.mocked(ask).mock.calls.at(-1)?.[21]?.posthogEventId
    ).toBeUndefined();
    await act(async () => mockEdit('user', 'Updated'));
    expect(jest.mocked(ask).mock.calls.at(-1)?.slice(19, 21)).toEqual([
      'pro',
      'max',
    ]);
    await act(async () => mockRegenerate('assistant'));
    expect(jest.mocked(ask).mock.calls.at(-1)?.slice(19, 21)).toEqual([
      'pro',
      'max',
    ]);
  } finally {
    await act(async () => root.unmount());
    sessionStorage.clear();
  }
});

it('forwards the shared-chat generation lifecycle to the messages list', async () => {
  sessionStorage.clear();
  const container = document.createElement('div');
  const root = createRoot(container);
  let resolveStart!: () => void;
  const pending = new Promise<void>(resolve => {
    resolveStart = resolve;
  });
  (ask as jest.Mock).mockReturnValueOnce({
    start: jest.fn(() => pending),
    cancel: jest.fn(),
    destroy: jest.fn(),
    getLastEventId: () => undefined,
    outcome: undefined,
  });
  (http.get as jest.Mock).mockResolvedValue({
    id: 'conversation',
    current_node: 'user',
    mapping: {
      user: {
        id: 'user',
        parent_id: '',
        children: [],
        message: { role: 'user', content: 'Hi' },
        attrs: { edition: 'pro' },
      },
    },
  });
  mockIsGenerating = undefined;
  const params: SendMessageParams = {
    query: 'Continue',
    tools: [],
    selectedResources: [],
    mode: ChatMode.ASK,
    edition: 'pro',
    level: 'max',
  };
  try {
    await act(async () => root.render(<SharedChatConversationPage />));
    expect(mockIsGenerating).toBe(false);

    let sending!: Promise<void>;
    await act(async () => {
      sending = mockSend(params);
    });
    expect(mockIsGenerating).toBe(true);

    await act(async () => {
      resolveStart();
      await sending;
    });
    expect(mockIsGenerating).toBe(false);
  } finally {
    await act(async () => root.unmount());
    sessionStorage.clear();
  }
});
