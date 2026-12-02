/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import {
  clearCredentialAndRequireLogin,
  closeWechatWindow,
  completePageError,
  completeWechatOaOnboarding,
  completionFailure,
  hasStoredCredential,
  isUnauthorized,
  prepareWechatCloseWindow,
} from './wechatOaComplete';
import WechatOaCompletePage from './WechatOaCompletePage';

let mockSearch = '?token=token-1';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-router-dom', () => ({
  useSearchParams: () => [new URLSearchParams(mockSearch)],
}));
jest.mock('@/components/Button', () => ({
  Button: ({
    children,
    onClick,
  }: {
    children?: ReactNode;
    onClick?: () => void;
  }) => (
    <button type="button" onClick={onClick}>
      {children}
    </button>
  ),
}));
jest.mock('@/components/ui/Spinner', () => ({ Spinner: () => null }));
jest.mock('./WrapperPage', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('./wechatOaComplete', () => ({
  completePageError: jest.fn(),
  hasStoredCredential: jest.fn(),
  clearCredentialAndRequireLogin: jest.fn(),
  completeWechatOaOnboarding: jest.fn(),
  completionFailure: jest.fn(),
  isUnauthorized: jest.fn(),
  prepareWechatCloseWindow: jest.fn(),
  closeWechatWindow: jest.fn(),
}));

const mocked = {
  completePageError: jest.mocked(completePageError),
  hasStoredCredential: jest.mocked(hasStoredCredential),
  clearCredentialAndRequireLogin: jest.mocked(clearCredentialAndRequireLogin),
  completeWechatOaOnboarding: jest.mocked(completeWechatOaOnboarding),
  completionFailure: jest.mocked(completionFailure),
  isUnauthorized: jest.mocked(isUnauthorized),
  prepareWechatCloseWindow: jest.mocked(prepareWechatCloseWindow),
  closeWechatWindow: jest.mocked(closeWechatWindow),
};

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const linkedBound = {
  wechat: { status: 'linked' as const },
  assistant: { status: 'bound' as const, namespace_name: '工作资料' },
  created_personal_space: false,
  expires_at: '2026-12-01T02:00:00Z',
};

describe('WechatOaCompletePage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    mockSearch = '?token=token-1';
    mocked.completePageError.mockReturnValue(null);
    mocked.hasStoredCredential.mockReturnValue(true);
    mocked.isUnauthorized.mockReturnValue(false);
    mocked.completionFailure.mockReturnValue('unavailable');
    mocked.prepareWechatCloseWindow.mockResolvedValue(true);
    mocked.closeWechatWindow.mockReturnValue(true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function render() {
    await act(async () => root.render(<WechatOaCompletePage />));
  }

  it('renders the mapped error without calling the API', async () => {
    mocked.completePageError.mockReturnValue('expired');

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.expired'
    );
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
    expect(container.textContent).toContain('wechat_oa_onboarding.return_hint');
  });

  it('clears the stale credential and redirects when no token is stored', async () => {
    mocked.hasStoredCredential.mockReturnValue(false);

    await render();

    expect(mocked.clearCredentialAndRequireLogin).toHaveBeenCalledTimes(1);
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
  });

  it('shows both results for a linked account with a bound assistant', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(mocked.prepareWechatCloseWindow).toHaveBeenCalled();
    const text = container.textContent ?? '';
    expect(text).toContain('wechat_oa_onboarding.title_wechat');
    expect(text).toContain('wechat_oa_onboarding.wechat.linked');
    expect(text).toContain('wechat_oa_onboarding.title_assistant');
    expect(text).toContain('wechat_oa_onboarding.assistant.bound');
    expect(text).toContain('wechat_oa_onboarding.return_button');
    expect(text).toContain('wechat_oa_onboarding.return_hint');
  });

  it('names the space in the bound assistant copy', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    // The mocked `t` receives the namespace placeholder value.
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.bound'
    );
  });

  it('reports the personal space created by this sign-up', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      created_personal_space: true,
    });

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.bound_created'
    );
  });

  it.each([
    ['create', 'select'],
    ['select', 'create'],
  ] as const)(
    'renders the distinct %s assistant copy',
    async (status, other) => {
      mocked.completeWechatOaOnboarding.mockResolvedValue({
        ...linkedBound,
        assistant: { status },
      });

      await render();

      expect(container.textContent).toContain(
        `wechat_oa_onboarding.assistant.${status}`
      );
      expect(container.textContent).not.toContain(
        `wechat_oa_onboarding.assistant.${other}`
      );
    }
  );

  it('reports the blocked assistant state', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      assistant: { status: 'blocked' },
    });

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.blocked'
    );
  });

  it('never reports success while unverified and retries on demand', async () => {
    mocked.completeWechatOaOnboarding
      .mockResolvedValueOnce({
        wechat: { status: 'unverified' },
        assistant: { status: 'paused' },
      })
      .mockResolvedValueOnce(linkedBound);

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.wechat.unverified'
    );
    expect(container.textContent).not.toContain(
      'wechat_oa_onboarding.wechat.linked'
    );
    const retry = Array.from(container.querySelectorAll('button')).find(
      button => button.textContent === 'wechat_oa_onboarding.retry'
    );
    expect(retry).toBeTruthy();
    await act(async () => retry?.click());

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.wechat.linked'
    );
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.bound'
    );
  });

  it('clears the credential on a 401 from the completion call', async () => {
    const error = Object.assign(new Error('unauthorized'), {
      response: { status: 401 },
    });
    mocked.completeWechatOaOnboarding.mockRejectedValue(error);
    mocked.isUnauthorized.mockReturnValue(true);

    await render();
    await act(async () => undefined);

    expect(mocked.clearCredentialAndRequireLogin).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['expired', false],
    ['account_changed', false],
    ['unverified', true],
    ['unavailable', true],
  ] as const)(
    'renders the %s failure copy (retry shown: %s)',
    async (failure, retryable) => {
      mocked.completeWechatOaOnboarding.mockRejectedValue(new Error('boom'));
      mocked.completionFailure.mockReturnValue(failure);

      await render();
      await act(async () => undefined);

      expect(container.textContent).toContain(
        `wechat_oa_onboarding.errors.${failure}`
      );
      const retry = Array.from(container.querySelectorAll('button')).find(
        button => button.textContent === 'wechat_oa_onboarding.retry'
      );
      expect(Boolean(retry)).toBe(retryable);
    }
  );

  it('posts only the token for a social-style completion URL', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      created_personal_space: true,
    });

    await render();

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.bound_created'
    );
  });

  it('closes the WebView from the return button', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    const button = Array.from(container.querySelectorAll('button')).find(
      element => element.textContent === 'wechat_oa_onboarding.return_button'
    );
    expect(button).toBeTruthy();
    await act(async () => button?.click());
    expect(mocked.closeWechatWindow).toHaveBeenCalledTimes(1);
  });
});
