import { renderToStaticMarkup } from 'react-dom/server';

import { Header } from './Header';

jest.mock('@/lib/sendTrackEvent', () => ({ track: jest.fn() }));

jest.mock('./CreatorSignupItem', () => ({
  CreatorSignupItem: () => <span>sidebar.creator_signup</span>,
}));

const useTranslationMock = jest.fn();
let mockConversationId: string | undefined;

jest.mock('react-i18next', () => ({
  useTranslation: () => useTranslationMock(),
}));

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/namespace-1/chat' }),
  useParams: () => ({ conversation_id: mockConversationId }),
}));

jest.mock('@/hooks/useIsTouch', () => ({
  useIsTouch: () => false,
}));

jest.mock('@/components/notification/hooks/useNotifications', () => ({
  useNotificationUnreadCount: () => 0,
}));

jest.mock('@/page/search', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/components/invite-dialog/ActionDialog', () => ({
  __esModule: true,
  default: ({ trigger }: { trigger: React.ReactNode }) => <>{trigger}</>,
}));

jest.mock('@/components/notification', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('@/assets/icons/ChatIcon', () => ({
  ChatIcon: () => <svg data-testid="chat-icon" />,
}));

jest.mock('@/components/ui/Sidebar', () => ({
  useSidebar: () => ({ isMobile: false, open: true, openMobile: false }),
  SidebarMenu: ({ children }: React.PropsWithChildren) => <nav>{children}</nav>,
  SidebarMenuItem: ({ children }: React.PropsWithChildren) => (
    <div>{children}</div>
  ),
  SidebarMenuButton: ({
    children,
    isActive,
  }: React.PropsWithChildren<{ isActive?: boolean }>) => (
    <div data-active={!!isActive}>{children}</div>
  ),
}));

jest.mock('@/components/tooltip', () => ({
  TooltipProvider: ({ children }: React.PropsWithChildren) => <>{children}</>,
  Tooltip: ({ children }: React.PropsWithChildren) => <>{children}</>,
  TooltipTrigger: ({ children }: React.PropsWithChildren) => <>{children}</>,
  TooltipContent: ({
    children,
    className,
  }: React.PropsWithChildren<{ className?: string }>) => (
    <div className={className}>{children}</div>
  ),
}));

function renderHeader(language: string, commercial?: boolean): string {
  useTranslationMock.mockReturnValue({
    i18n: { language },
    t: (key: string) => key,
  });
  return renderToStaticMarkup(
    <Header
      commercial={commercial}
      onActiveKey={jest.fn()}
      onSearch={jest.fn()}
    />
  );
}

describe('Header', () => {
  beforeEach(() => {
    useTranslationMock.mockReset();
    mockConversationId = undefined;
  });

  it.each(['zh-CN', 'en-US'])(
    'keeps community, referrals and creator signup in order in %s',
    language => {
      const html = renderHeader(language, true);
      expect(html).toContain('href="/community/"');
      expect(html).toContain('notification_modal.tags.community');
      expect(html).toContain('lucide-gift');
      expect(html.indexOf('inviteReferral.homeEntry')).toBeGreaterThan(
        html.indexOf('notification_modal.tags.community')
      );
      expect(html.indexOf('sidebar.creator_signup')).toBeGreaterThan(
        html.indexOf('inviteReferral.homeEntry')
      );
      expect(html).not.toContain('download_app');
    }
  );

  it('keeps referrals without signup outside commercial workspaces', () => {
    for (const commercial of [undefined, false]) {
      const html = renderHeader('zh-CN', commercial);
      expect(html).toContain('inviteReferral.homeEntry');
      expect(html).not.toContain('sidebar.creator_signup');
    }
  });

  it('highlights the chat entry only when no conversation is selected', () => {
    expect(renderHeader('en-US')).toContain('data-active="true"');
    mockConversationId = 'conversation-1';
    expect(renderHeader('en-US')).not.toContain('data-active="true"');
  });
});
