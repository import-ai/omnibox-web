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
  isMiniProgramEnvironment,
  isUnauthorized,
  prepareWechatCloseWindow,
  rebindWechatOaOnboarding,
  restartWechatOaOnboarding,
  switchAccountToOnboarding,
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
  rebindWechatOaOnboarding: jest.fn(),
  restartWechatOaOnboarding: jest.fn(),
  switchAccountToOnboarding: jest.fn(),
  completionFailure: jest.fn(),
  isMiniProgramEnvironment: jest.fn(),
  isUnauthorized: jest.fn(),
  prepareWechatCloseWindow: jest.fn(),
  closeWechatWindow: jest.fn(),
}));

const mocked = {
  completePageError: jest.mocked(completePageError),
  hasStoredCredential: jest.mocked(hasStoredCredential),
  clearCredentialAndRequireLogin: jest.mocked(clearCredentialAndRequireLogin),
  completeWechatOaOnboarding: jest.mocked(completeWechatOaOnboarding),
  rebindWechatOaOnboarding: jest.mocked(rebindWechatOaOnboarding),
  restartWechatOaOnboarding: jest.mocked(restartWechatOaOnboarding),
  switchAccountToOnboarding: jest.mocked(switchAccountToOnboarding),
  completionFailure: jest.mocked(completionFailure),
  isMiniProgramEnvironment: jest.mocked(isMiniProgramEnvironment),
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

const conflictAccount = {
  wechat: { status: 'conflict_account' as const },
  assistant: { status: 'paused' as const },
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
    mocked.isMiniProgramEnvironment.mockReturnValue(false);
    mocked.isUnauthorized.mockReturnValue(false);
    mocked.completionFailure.mockReturnValue('unavailable');
    mocked.prepareWechatCloseWindow.mockResolvedValue(true);
    mocked.closeWechatWindow.mockReturnValue(true);
    mocked.rebindWechatOaOnboarding.mockResolvedValue(linkedBound);
    mocked.restartWechatOaOnboarding.mockResolvedValue({
      token: 'new-token',
      expires_at: '2026-12-02T01:00:00.000Z',
    });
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

  function findButton(label: string): HTMLButtonElement | undefined {
    return Array.from(container.querySelectorAll('button')).find(
      button => button.textContent === label
    );
  }

  it('renders the mapped error without calling the API', async () => {
    mocked.completePageError.mockReturnValue('expired');

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.expired.title'
    );
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.expired.desc'
    );
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.title_failure'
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

  it('shows the bound success card', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith(
      'token-1',
      undefined
    );
    expect(mocked.prepareWechatCloseWindow).toHaveBeenCalled();
    const text = container.textContent ?? '';
    expect(text).toContain('wechat_oa_onboarding.title_bound');
    expect(text).toContain('wechat_oa_onboarding.wechat.linked_title');
    expect(text).toContain('wechat_oa_onboarding.assistant.bound_title');
    expect(text).toContain('wechat_oa_onboarding.assistant.bound_desc');
    expect(text).toContain('wechat_oa_onboarding.return_button');
    expect(text).toContain('wechat_oa_onboarding.return_hint');
  });

  it('reports the personal space created by this sign-up', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      created_personal_space: true,
    });

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.bound_created_desc'
    );
  });

  it.each([
    ['select', 'create'],
    ['create', 'select'],
  ] as const)('renders the distinct %s pending copy', async (status, other) => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      assistant: { status },
    });

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.title_success'
    );
    expect(container.textContent).toContain(
      `wechat_oa_onboarding.assistant.${status}_desc`
    );
    expect(container.textContent).not.toContain(
      `wechat_oa_onboarding.assistant.${other}_desc`
    );
  });

  it('reports the blocked assistant state', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      assistant: { status: 'blocked' },
    });

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.blocked_desc'
    );
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.title_failure'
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
      'wechat_oa_onboarding.wechat.unverified_title'
    );
    expect(container.textContent).not.toContain(
      'wechat_oa_onboarding.wechat.linked_title'
    );
    const retry = findButton('wechat_oa_onboarding.wechat.retry');
    expect(retry).toBeTruthy();
    await act(async () => retry?.click());

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('wechat_oa_onboarding.title_bound');
  });

  it('refreshes a pending assistant row when the page becomes visible', async () => {
    mocked.completeWechatOaOnboarding
      .mockResolvedValueOnce({
        ...linkedBound,
        assistant: { status: 'select' as const },
      })
      .mockResolvedValueOnce(linkedBound);

    await render();
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.pending_title'
    );

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.bound_title'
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
    ['identity_mismatch', false],
  ] as const)(
    'renders the %s failure copy (retry shown: %s)',
    async (failure, retryable) => {
      mocked.completeWechatOaOnboarding.mockRejectedValue(new Error('boom'));
      mocked.completionFailure.mockReturnValue(failure);

      await render();
      await act(async () => undefined);

      expect(container.textContent).toContain(
        `wechat_oa_onboarding.errors.${failure}.title`
      );
      expect(container.textContent).toContain(
        `wechat_oa_onboarding.errors.${failure}.desc`
      );
      const retry = findButton('wechat_oa_onboarding.wechat.retry');
      expect(Boolean(retry)).toBe(retryable);
    }
  );

  it('offers no switch or retry for a link completed by another account', async () => {
    mocked.completeWechatOaOnboarding.mockRejectedValue(new Error('changed'));
    mocked.completionFailure.mockReturnValue('account_changed');

    await render();
    await act(async () => undefined);

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.account_changed.title'
    );
    expect(
      findButton('wechat_oa_onboarding.wechat.switch_account')
    ).toBeUndefined();
    expect(findButton('wechat_oa_onboarding.wechat.retry')).toBeUndefined();
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.failure_title'
    );
  });

  it('posts only the token for a social-style completion URL', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      created_personal_space: true,
    });

    await render();

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith(
      'token-1',
      undefined
    );
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.bound_created_desc'
    );
  });

  it('passes the mini program proof from the URL to the completion', async () => {
    mockSearch = '?token=token-1&mp=1&mp_proof=mp-proof-1';
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith(
      'token-1',
      'mp-proof-1'
    );
  });

  it('rebinds the account from the conflict row', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.wechat.conflict_account_title'
    );
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.paused_desc'
    );
    const bind = findButton('wechat_oa_onboarding.wechat.bind_current');
    expect(bind).toBeTruthy();
    await act(async () => bind?.click());

    expect(mocked.rebindWechatOaOnboarding).toHaveBeenCalledWith(
      'token-1',
      undefined
    );
    expect(container.textContent).toContain('wechat_oa_onboarding.title_bound');
  });

  it('switches the account from the conflict row', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);

    await render();

    const switchButton = findButton(
      'wechat_oa_onboarding.wechat.switch_account'
    );
    expect(switchButton).toBeTruthy();
    await act(async () => switchButton?.click());
    await act(async () => undefined);

    expect(mocked.restartWechatOaOnboarding).toHaveBeenCalledWith(
      'token-1',
      undefined
    );
    expect(mocked.switchAccountToOnboarding).toHaveBeenCalledWith(
      'new-token',
      undefined
    );
  });

  it('offers only the account switch when the WeChat belongs to another account', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...conflictAccount,
      wechat: { status: 'conflict_wechat' as const },
    });

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.wechat.conflict_wechat_title'
    );
    expect(
      findButton('wechat_oa_onboarding.wechat.bind_current')
    ).toBeUndefined();
    expect(
      findButton('wechat_oa_onboarding.wechat.switch_account')
    ).toBeTruthy();
  });

  it('shows the failure copy when the rebind is refused', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);
    mocked.rebindWechatOaOnboarding.mockRejectedValue(new Error('conflict'));
    mocked.completionFailure.mockReturnValue('account_changed');

    await render();
    const bind = findButton('wechat_oa_onboarding.wechat.bind_current');
    await act(async () => bind?.click());
    await act(async () => undefined);

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.account_changed.title'
    );
  });

  it('retries the failed rebind action', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);
    mocked.rebindWechatOaOnboarding
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(linkedBound);
    mocked.completionFailure.mockReturnValue('unavailable');

    await render();
    const bind = findButton('wechat_oa_onboarding.wechat.bind_current');
    await act(async () => bind?.click());
    await act(async () => undefined);

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.unavailable.title'
    );
    const retry = findButton('wechat_oa_onboarding.wechat.retry');
    expect(retry).toBeTruthy();
    await act(async () => retry?.click());
    await act(async () => undefined);

    expect(mocked.rebindWechatOaOnboarding).toHaveBeenCalledTimes(2);
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('wechat_oa_onboarding.title_bound');
  });

  it('closes the WebView from the return button', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    const button = findButton('wechat_oa_onboarding.return_button');
    expect(button).toBeTruthy();
    await act(async () => button?.click());
    expect(mocked.closeWechatWindow).toHaveBeenCalledTimes(1);
  });

  it('uses the mini program hint and keeps the return button', async () => {
    mockSearch = '?token=token-1&mp=1';
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    expect(mocked.prepareWechatCloseWindow).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.return_hint_mp'
    );
    expect(findButton('wechat_oa_onboarding.return_button')).toBeTruthy();
  });

  it('uses the mini program mode from the environment', async () => {
    mocked.isMiniProgramEnvironment.mockReturnValue(true);
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    expect(mocked.prepareWechatCloseWindow).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.return_hint_mp'
    );
  });
});
