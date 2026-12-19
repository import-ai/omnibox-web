/** @jest-environment jsdom */
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { http } from '@/lib/request';
import { getAuthSuccessRedirect } from '@/page/user/authRedirect';
import { fetchRootResources } from '@/service/resource';

import AgentAuthorizePage from './AgentAuthorizePage';

jest.mock('@/lib/request', () => ({ http: { post: jest.fn() } }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  useSearchParams: () => [new URLSearchParams({ auth_code: 'a'.repeat(64) })],
  Navigate: ({ to }: { to: string }) => <span>{to}</span>,
}));
jest.mock('@/page/user/WrapperPage', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
jest.mock('@/hooks/useConfig', () => () => ({
  config: { commercial: true },
  loading: false,
}));
let mockSpaces = [{ name: 'Example', id: 'ns' }];
jest.mock('@/hooks/useNamespaceList', () => () => ({
  data: mockSpaces,
}));
jest.mock('@/service/resource', () => ({
  fetchRootResources: jest
    .fn()
    .mockResolvedValue({ private: { id: 'personal' } }),
}));
jest.mock('@/page/settings/tabs/account/APIKeyScopeSelect', () => ({
  APIKeyScopeSelect: () => null,
}));
jest.mock('@/page/settings/tabs/account/APIKeyForm', () => ({
  API_KEY_PERMISSION_MATRIX: [
    { target: 'resources', actions: ['read', 'delete'] },
  ],
}));
jest.mock('@/components/Button', () => ({
  Button: ({
    children,
    onClick,
    disabled,
  }: {
    children: ReactNode;
    onClick: () => void;
    disabled: boolean;
  }) => (
    <button disabled={disabled} onClick={onClick}>
      {children}
    </button>
  ),
}));
jest.mock('@/components/Checkbox', () => ({ Checkbox: () => null }));
jest.mock('@/components/ui/Spinner', () => ({ Spinner: () => null }));
jest.mock('@/components/ui/Select', () => ({
  Select: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectTrigger: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SelectItem: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

it.each(['approved', 'denied', 'login', 'expired', 'processed', 'removed'])(
  'explicit agent decision: %s',
  async state => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mockSpaces = [{ name: 'Example', id: 'ns' }];
    localStorage.clear();
    if (state !== 'login') localStorage.setItem('uid', 'user');
    const post = http.post as jest.Mock;
    post
      .mockReset()
      .mockResolvedValueOnce({ status: 'pending', confirm_code: 'ABCD-1234' })
      .mockResolvedValueOnce({ status: state });
    const el = document.createElement('div');
    const root = createRoot(el);
    try {
      await act(async () => root.render(<AgentAuthorizePage />));
      if (state === 'login') {
        expect(post).not.toHaveBeenCalled();
        expect(el.textContent).toContain(
          encodeURIComponent('/agent/authorize?auth_code=')
        );
        return;
      }
      expect(el.textContent).toContain('ABCD-1234');
      expect(post).toHaveBeenCalledTimes(1);
      if (state === 'removed') {
        mockSpaces = [{ name: 'Other', id: 'other' }];
        await act(async () => root.render(<AgentAuthorizePage />));
        expect(el.querySelector('button')?.disabled).toBe(true);
        expect(post).toHaveBeenCalledTimes(1);
        return;
      }
      const approve = state !== 'denied';
      await act(async () =>
        el.querySelectorAll('button')[approve ? 0 : 1].click()
      );
      if (approve) {
        expect(post).toHaveBeenLastCalledWith(
          '/agent-session/decide',
          expect.objectContaining({
            approve: true,
            namespace_id: 'ns',
            attrs: expect.objectContaining({
              root_resource_id: 'personal',
              permissions: [{ target: 'resources', permissions: ['read'] }],
            }),
          })
        );
      } else {
        expect(post).toHaveBeenLastCalledWith('/agent-session/decide', {
          auth_code: 'a'.repeat(64),
          approve: false,
        });
      }
      expect(el.textContent).toContain('agentSetup.' + state);
    } finally {
      await act(async () => root.unmount());
      localStorage.clear();
    }
  }
);

it('shows submit error without refetching info and allows retrying decide', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  mockSpaces = [{ name: 'Example', id: 'ns' }];
  localStorage.setItem('uid', 'user');
  const post = http.post as jest.Mock;
  post
    .mockReset()
    .mockResolvedValueOnce({ status: 'pending', confirm_code: 'ABCD-1234' })
    .mockRejectedValueOnce(new Error('network'))
    .mockResolvedValueOnce({ status: 'approved' });
  const el = document.createElement('div');
  const root = createRoot(el);
  try {
    await act(async () => root.render(<AgentAuthorizePage />));
    await act(async () => el.querySelectorAll('button')[0].click());
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(
      'agentSetup.failed'
    );
    expect(post).toHaveBeenCalledTimes(2);
    await act(async () => el.querySelectorAll('button')[0].click());
    expect(post).toHaveBeenCalledTimes(3);
    expect(post).toHaveBeenLastCalledWith(
      '/agent-session/decide',
      expect.objectContaining({ approve: true })
    );
    expect(el.textContent).toContain('agentSetup.approved');
  } finally {
    await act(async () => root.unmount());
    localStorage.clear();
  }
});

it('preserves /agent/authorize across post-login redirect without namespace check', async () => {
  const resolver = jest.fn().mockResolvedValue(false);
  const target = await getAuthSuccessRedirect(
    '/agent/authorize?auth_code=' + 'b'.repeat(64),
    { origin: 'https://www.omnibox.pro', namespaceAccessResolver: resolver }
  );
  expect(target).toBe('/agent/authorize?auth_code=' + 'b'.repeat(64));
  expect(resolver).not.toHaveBeenCalled();
});

it('suggests a refresh when root loading fails and still allows cancel', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  localStorage.setItem('uid', 'user');
  mockSpaces = [{ name: 'Example', id: 'ns' }];
  (fetchRootResources as jest.Mock).mockRejectedValueOnce(new Error('network'));
  const post = http.post as jest.Mock;
  post
    .mockReset()
    .mockResolvedValueOnce({ status: 'pending', confirm_code: 'ABCD-1234' })
    .mockResolvedValueOnce({ status: 'denied' });
  const el = document.createElement('div'),
    root = createRoot(el);
  try {
    await act(async () => root.render(<AgentAuthorizePage />));
    expect(el.querySelector('[role="alert"]')?.textContent).toBe(
      'agentSetup.refresh'
    );
    const buttons = el.querySelectorAll('button');
    expect(buttons[0].disabled).toBe(true);
    await act(async () => buttons[1].click());
    expect(post).toHaveBeenLastCalledWith('/agent-session/decide', {
      auth_code: 'a'.repeat(64),
      approve: false,
    });
  } finally {
    await act(async () => root.unmount());
    localStorage.clear();
  }
});
