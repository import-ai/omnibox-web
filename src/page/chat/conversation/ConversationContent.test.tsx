/** @jest-environment node */
import { renderToStaticMarkup } from 'react-dom/server';

import { ConversationFooter } from './ConversationContent';

const mockDisplay = jest.fn();
jest.mock('@/lib/VisibleChatError', () => ({
  VisibleChatError: ({ data }: { data: unknown }) => {
    mockDisplay(data);
    return null;
  },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/page/chat/agent-credits/useAgentCredits', () => ({
  useAgentCredits: () => ({}),
}));
jest.mock('@/components/Button', () => ({}));
jest.mock('@/components/ui/Marker', () => ({}));
jest.mock('@/components/ui/Spinner', () => ({}));
jest.mock('@/page/chat/agent-credits/AgentCredits', () => ({}));
jest.mock('@/page/chat/chat-input', () => ({}));
jest.mock(
  '@/page/chat/credits-low-balance/CreditsLowBalanceNotice',
  () => ({})
);
jest.mock('@/page/chat/messages', () => ({}));
jest.mock('@/page/chat/messages/MessageIndex', () => ({}));
jest.mock('@/page/chat/share/ConversationShareControls', () => ({}));
jest.mock('./Scrollbar', () => ({}));

test('only failed receipts expose safe inline error metadata with the server message ID', () => {
  const props = {
    compact: false,
    commercial: false,
    context: {
      conversation: { id: 'chat' },
      initialSendPending: true,
      submissions: [
        { disposition: 'queued', client_request_id: 'waiting' },
        {
          disposition: 'failed',
          client_request_id: 'r',
          id: 'm',
          query: 'private',
          error: 'raw',
        },
      ],
    },
    share: { isSelecting: false },
  } as unknown as React.ComponentProps<typeof ConversationFooter>;
  renderToStaticMarkup(<ConversationFooter {...props} />);
  expect(mockDisplay).toHaveBeenCalledTimes(1);
  expect(mockDisplay).toHaveBeenCalledWith({
    surface: 'inline',
    chatId: 'chat',
    requestId: 'r',
    messageId: 'm',
    text: 'chat.delivery.send_failed',
  });
});
