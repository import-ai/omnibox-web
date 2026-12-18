/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { establishServerSession } from './session';
import {
  buildNativeResultKey,
  buildNativeResultPath,
  clearCredentialAndRequireLogin,
  clearNativeResultRedirectKey,
  closeWechatWindow,
  completePageError,
  completeWechatOaOnboarding,
  completionFailure,
  dropHandoffParam,
  hasStoredCredential,
  isHandoffRedeemed,
  isMiniProgramEnvironment,
  isNativeSuccessResult,
  isUnauthorized,
  markHandoffRedeemed,
  markNativeResultRedirectKey,
  normalizeResultLanguage,
  prepareMiniProgramReturn,
  prepareWechatCloseWindow,
  readHandoffFromHistory,
  readHandoffToken,
  readNativeResultRedirectKey,
  readRecoverableHandoff,
  rebindWechatOaOnboarding,
  redeemWechatOaHandoff,
  redirectToMiniProgramResult,
  rememberCurrentHandoff,
  restartWechatOaOnboarding,
  returnToWechatChat,
  storeHandoffToken,
  switchAccountToOnboarding,
} from './wechatOaComplete';
import WechatOaCompletePage from './WechatOaCompletePage';

let mockSearch = '?handoff=code-1&lng=zh-CN';
let mockLanguage: string | undefined = 'zh-CN';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: mockLanguage },
  }),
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
jest.mock('./session', () => ({ establishServerSession: jest.fn() }));
jest.mock('./util', () => ({
  CREDENTIAL_CHANGED_EVENT: 'omnibox:credential-changed',
}));
jest.mock('./wechatOaComplete', () => ({
  completePageError: jest.fn(),
  hasStoredCredential: jest.fn(),
  clearCredentialAndRequireLogin: jest.fn(),
  completeWechatOaOnboarding: jest.fn(),
  rebindWechatOaOnboarding: jest.fn(),
  restartWechatOaOnboarding: jest.fn(),
  redeemWechatOaHandoff: jest.fn(),
  readHandoffFromHistory: jest.fn(),
  readHandoffToken: jest.fn(),
  readRecoverableHandoff: jest.fn(),
  rememberCurrentHandoff: jest.fn(),
  storeHandoffToken: jest.fn(),
  markHandoffRedeemed: jest.fn(),
  isHandoffRedeemed: jest.fn(),
  dropHandoffParam: jest.fn(),
  switchAccountToOnboarding: jest.fn(),
  completionFailure: jest.fn(),
  isMiniProgramEnvironment: jest.fn(),
  isUnauthorized: jest.fn(),
  prepareMiniProgramReturn: jest.fn(),
  prepareWechatCloseWindow: jest.fn(),
  returnToWechatChat: jest.fn(),
  closeWechatWindow: jest.fn(),
  normalizeResultLanguage: jest.fn(),
  isNativeSuccessResult: jest.fn(),
  buildNativeResultPath: jest.fn(),
  buildNativeResultKey: jest.fn(),
  redirectToMiniProgramResult: jest.fn(),
  readNativeResultRedirectKey: jest.fn(),
  markNativeResultRedirectKey: jest.fn(),
  clearNativeResultRedirectKey: jest.fn(),
}));

const mocked = {
  establishServerSession: jest.mocked(establishServerSession),
  completePageError: jest.mocked(completePageError),
  hasStoredCredential: jest.mocked(hasStoredCredential),
  clearCredentialAndRequireLogin: jest.mocked(clearCredentialAndRequireLogin),
  completeWechatOaOnboarding: jest.mocked(completeWechatOaOnboarding),
  rebindWechatOaOnboarding: jest.mocked(rebindWechatOaOnboarding),
  restartWechatOaOnboarding: jest.mocked(restartWechatOaOnboarding),
  redeemWechatOaHandoff: jest.mocked(redeemWechatOaHandoff),
  readHandoffFromHistory: jest.mocked(readHandoffFromHistory),
  readHandoffToken: jest.mocked(readHandoffToken),
  readRecoverableHandoff: jest.mocked(readRecoverableHandoff),
  rememberCurrentHandoff: jest.mocked(rememberCurrentHandoff),
  storeHandoffToken: jest.mocked(storeHandoffToken),
  markHandoffRedeemed: jest.mocked(markHandoffRedeemed),
  isHandoffRedeemed: jest.mocked(isHandoffRedeemed),
  dropHandoffParam: jest.mocked(dropHandoffParam),
  switchAccountToOnboarding: jest.mocked(switchAccountToOnboarding),
  completionFailure: jest.mocked(completionFailure),
  isMiniProgramEnvironment: jest.mocked(isMiniProgramEnvironment),
  isUnauthorized: jest.mocked(isUnauthorized),
  prepareMiniProgramReturn: jest.mocked(prepareMiniProgramReturn),
  prepareWechatCloseWindow: jest.mocked(prepareWechatCloseWindow),
  returnToWechatChat: jest.mocked(returnToWechatChat),
  closeWechatWindow: jest.mocked(closeWechatWindow),
  normalizeResultLanguage: jest.mocked(normalizeResultLanguage),
  isNativeSuccessResult: jest.mocked(isNativeSuccessResult),
  buildNativeResultPath: jest.mocked(buildNativeResultPath),
  buildNativeResultKey: jest.mocked(buildNativeResultKey),
  redirectToMiniProgramResult: jest.mocked(redirectToMiniProgramResult),
  readNativeResultRedirectKey: jest.mocked(readNativeResultRedirectKey),
  markNativeResultRedirectKey: jest.mocked(markNativeResultRedirectKey),
  clearNativeResultRedirectKey: jest.mocked(clearNativeResultRedirectKey),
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

const linkedSelect = {
  wechat: { status: 'linked' as const },
  assistant: { status: 'select' as const },
  created_personal_space: false,
  expires_at: '2026-12-01T02:00:00Z',
};

const linkedCreate = {
  wechat: { status: 'linked' as const },
  assistant: { status: 'create' as const },
  created_personal_space: false,
  expires_at: '2026-12-01T02:00:00Z',
};

const RESULT_PATH =
  '/pages/result/index?assistant=bound&namespace=%E5%B7%A5%E4%BD%9C%E8%B5%84%E6%96%99&lng=zh-CN';

describe('WechatOaCompletePage', () => {
  let container: HTMLDivElement;
  let root: Root;
  let storedRedirectKey: string | null;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mockSearch = '?handoff=code-1&lng=zh-CN';
    mockLanguage = 'zh-CN';
    storedRedirectKey = null;
    window.history.replaceState(null, '', '/user/auth/wechat-oa/complete');
    // Mirror the real helpers: the dropped code survives in the tab's
    // history state.
    mocked.readHandoffFromHistory.mockImplementation(() => {
      const value = (
        window.history.state as { wechatOaHandoff?: unknown } | null
      )?.wechatOaHandoff;
      return typeof value === 'string' ? value : null;
    });
    mocked.dropHandoffParam.mockImplementation((handoff: string) => {
      window.history.replaceState(
        { ...(window.history.state ?? {}), wechatOaHandoff: handoff },
        '',
        '/user/auth/wechat-oa/complete?mp=1'
      );
    });
    mocked.completePageError.mockReturnValue(null);
    mocked.hasStoredCredential.mockReturnValue(true);
    mocked.readHandoffToken.mockReturnValue('token-1');
    mocked.isHandoffRedeemed.mockReturnValue(true);
    mocked.readRecoverableHandoff.mockReturnValue(null);
    mocked.rememberCurrentHandoff.mockImplementation(() => undefined);
    mocked.establishServerSession.mockReset();
    mocked.establishServerSession.mockResolvedValue('user-a');
    mocked.redeemWechatOaHandoff.mockResolvedValue({
      token: 'token-1',
      expires_at: '2026-12-01T02:00:00.000Z',
    });
    mocked.isMiniProgramEnvironment.mockReturnValue(false);
    mocked.isUnauthorized.mockReturnValue(false);
    mocked.completionFailure.mockReturnValue('unavailable');
    mocked.prepareMiniProgramReturn.mockResolvedValue(true);
    mocked.prepareWechatCloseWindow.mockResolvedValue(true);
    mocked.returnToWechatChat.mockResolvedValue(true);
    mocked.closeWechatWindow.mockReturnValue(true);
    mocked.normalizeResultLanguage.mockImplementation((language: unknown) =>
      typeof language === 'string' &&
      language.trim().toLowerCase().startsWith('zh')
        ? 'zh-CN'
        : 'en'
    );
    mocked.isNativeSuccessResult.mockImplementation(
      result =>
        Boolean(result) &&
        result!.wechat.status === 'linked' &&
        result!.assistant.status === 'bound'
    );
    mocked.buildNativeResultPath.mockReturnValue(null);
    mocked.buildNativeResultKey.mockImplementation(
      (result, handoff, language) =>
        result
          ? JSON.stringify([
              handoff ?? '',
              result.assistant.status,
              result.assistant.namespace_name ?? '',
              result.created_personal_space === true,
              language,
            ])
          : null
    );
    mocked.redirectToMiniProgramResult.mockResolvedValue(true);
    mocked.readNativeResultRedirectKey.mockImplementation(
      () => storedRedirectKey
    );
    mocked.markNativeResultRedirectKey.mockImplementation(key => {
      storedRedirectKey = key;
    });
    mocked.clearNativeResultRedirectKey.mockImplementation(key => {
      if (storedRedirectKey === key) {
        storedRedirectKey = null;
      }
    });
    mocked.rebindWechatOaOnboarding.mockResolvedValue(linkedBound);
    mocked.restartWechatOaOnboarding.mockResolvedValue({
      token: 'new-token',
      expires_at: '2026-12-02T01:00:00.000Z',
      handoff: 'new-code',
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

  function deferred<T>() {
    let resolve: (value: T) => void = () => undefined;
    let reject: (reason?: unknown) => void = () => undefined;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  // Installs a fresh root after the unmount so afterEach's unmount targets an
  // empty one.
  async function unmountPage() {
    await act(async () => root.unmount());
    container.remove();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  }

  it('renders the mapped error without redeeming or calling the API', async () => {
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
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
    expect(container.textContent).toContain('wechat_oa_onboarding.return_hint');
  });

  it('clears the stale credential and redirects when no credential is stored', async () => {
    mocked.hasStoredCredential.mockReturnValue(false);

    await render();

    expect(mocked.clearCredentialAndRequireLogin).toHaveBeenCalledTimes(1);
    expect(mocked.establishServerSession).not.toHaveBeenCalled();
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
  });

  it('shows the expired copy when the handoff parameter is missing', async () => {
    mockSearch = '?mp=1';

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.expired.title'
    );
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
  });

  it('awaits the session exchange before redeeming or completing', async () => {
    const order: string[] = [];
    let resolveExchange: (uid: string) => void = () => undefined;
    mocked.establishServerSession.mockImplementation(() => {
      order.push('exchange');
      return new Promise<string>(resolve => {
        resolveExchange = resolve;
      });
    });
    mocked.readHandoffToken.mockReturnValue(null);
    mocked.isHandoffRedeemed.mockReturnValue(false);
    mocked.redeemWechatOaHandoff.mockImplementation(async () => {
      order.push('redeem');
      return { token: 'token-2', expires_at: '2026-12-02T01:00:00.000Z' };
    });
    mocked.completeWechatOaOnboarding.mockImplementation(async () => {
      order.push('complete');
      return linkedBound;
    });

    await render();

    expect(mocked.establishServerSession).toHaveBeenCalledTimes(1);
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();

    await act(async () => resolveExchange('user-a'));
    await act(async () => undefined);

    expect(order).toEqual(['exchange', 'redeem', 'complete']);
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-2');
  });

  it('awaits the session exchange before completing with a cached token', async () => {
    const order: string[] = [];
    mocked.establishServerSession.mockImplementation(async () => {
      order.push('exchange');
      return 'user-a';
    });
    mocked.completeWechatOaOnboarding.mockImplementation(async () => {
      order.push('complete');
      return linkedBound;
    });

    await render();

    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(order).toEqual(['exchange', 'complete']);
  });

  it('clears the credential and redirects when the exchange is unauthorized', async () => {
    const error = Object.assign(new Error('unauthorized'), {
      response: { status: 401 },
    });
    mocked.establishServerSession.mockRejectedValue(error);
    mocked.isUnauthorized.mockImplementation(
      cause =>
        (cause as { response?: { status?: number } })?.response?.status === 401
    );

    await render();
    await act(async () => undefined);

    expect(mocked.clearCredentialAndRequireLogin).toHaveBeenCalledTimes(1);
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
  });

  it('retries the session exchange after a non-auth failure', async () => {
    mocked.establishServerSession
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce('user-a');
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();
    await act(async () => undefined);

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.unavailable.title'
    );
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();

    const retry = findButton('wechat_oa_onboarding.wechat.retry');
    expect(retry).toBeTruthy();
    await act(async () => retry?.click());
    await act(async () => undefined);

    expect(mocked.establishServerSession).toHaveBeenCalledTimes(2);
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(container.textContent).toContain('wechat_oa_onboarding.title_bound');
  });

  it('does not drive the page when the exchange resolves after the bearer changed', async () => {
    let resolveExchange: (uid: string) => void = () => undefined;
    let exchangeSignal: AbortSignal | undefined;
    mocked.establishServerSession.mockImplementation((signal?: AbortSignal) => {
      exchangeSignal = signal;
      return new Promise<string>(resolve => {
        resolveExchange = resolve;
      });
    });
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);
    localStorage.setItem('token', 'token-a');

    await render();
    await act(async () => {
      localStorage.setItem('token', 'token-b');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: 'token',
          oldValue: 'token-a',
          newValue: 'token-b',
        })
      );
    });
    await act(async () => resolveExchange('user-a'));
    await act(async () => undefined);

    expect(exchangeSignal?.aborted).toBe(true);
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.unavailable.title'
    );
  });

  it('recovers a redeemed handoff from the tab pointer after the login round-trip', async () => {
    mockSearch = '?mp=1';
    mocked.readHandoffFromHistory.mockReturnValue(null);
    mocked.readRecoverableHandoff.mockReturnValue('code-1');
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();
    await act(async () => undefined);

    expect(mocked.readRecoverableHandoff).toHaveBeenCalled();
    expect(mocked.establishServerSession).toHaveBeenCalledTimes(1);
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.dropHandoffParam).toHaveBeenCalledWith('code-1');
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(container.textContent).toContain('wechat_oa_onboarding.title_bound');
  });

  it('keeps the expired copy when the tab pointer has no cached token', async () => {
    mockSearch = '?mp=1';
    mocked.readHandoffFromHistory.mockReturnValue(null);
    // The real helper only returns a code whose session token is cached.
    mocked.readHandoffToken.mockReturnValue(null);
    mocked.readRecoverableHandoff.mockImplementation(() =>
      mocked.readHandoffToken('code-1') ? 'code-1' : null
    );

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.expired.title'
    );
    expect(mocked.establishServerSession).not.toHaveBeenCalled();
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
  });

  it('uses a cached session token without redeeming the code again', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    expect(mocked.readHandoffToken).toHaveBeenCalledWith('code-1');
    expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    expect(mocked.dropHandoffParam).toHaveBeenCalledWith('code-1');
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
  });

  it('redeems the handoff and completes with the returned token', async () => {
    mocked.readHandoffToken.mockReturnValue(null);
    mocked.redeemWechatOaHandoff.mockResolvedValue({
      token: 'token-2',
      expires_at: '2026-12-02T01:00:00.000Z',
    });
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();
    await act(async () => undefined);

    expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledWith('code-1');
    expect(mocked.rememberCurrentHandoff).toHaveBeenCalledWith('code-1');
    expect(mocked.storeHandoffToken).toHaveBeenCalledWith('code-1', 'token-2');
    expect(mocked.markHandoffRedeemed).toHaveBeenCalledWith('code-1');
    expect(mocked.dropHandoffParam).toHaveBeenCalledWith('code-1');
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-2');
    expect(container.textContent).toContain('wechat_oa_onboarding.title_bound');
  });

  it('redeems the switch flow code once even with a cached token', async () => {
    let marked = false;
    mocked.readHandoffToken.mockReturnValue('new-token');
    mocked.isHandoffRedeemed.mockImplementation(() => marked);
    mocked.markHandoffRedeemed.mockImplementation(() => {
      marked = true;
    });
    mocked.redeemWechatOaHandoff.mockResolvedValue({
      token: 'new-token',
      expires_at: '2026-12-02T01:00:00.000Z',
    });
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();
    await act(async () => undefined);

    expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledTimes(1);
    expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledWith('code-1');
    expect(mocked.markHandoffRedeemed).toHaveBeenCalledWith('code-1');
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('new-token');

    await act(async () => root.unmount());
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mocked.completeWechatOaOnboarding.mockClear();

    await render();
    await act(async () => undefined);

    expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledTimes(1);
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('new-token');
  });

  it('falls back to a cached token when the redeem fails for a non-auth reason', async () => {
    mocked.readHandoffToken.mockReturnValue('token-1');
    mocked.isHandoffRedeemed.mockReturnValue(false);
    mocked.redeemWechatOaHandoff.mockRejectedValue(new Error('network'));
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();
    await act(async () => undefined);

    expect(mocked.markHandoffRedeemed).toHaveBeenCalledWith('code-1');
    expect(mocked.dropHandoffParam).toHaveBeenCalledWith('code-1');
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(container.textContent).not.toContain(
      'wechat_oa_onboarding.errors.expired.title'
    );
  });

  it('clears the stale credential when the redeem is unauthorized', async () => {
    mocked.readHandoffToken.mockReturnValue(null);
    const error = Object.assign(new Error('unauthorized'), {
      response: { status: 401 },
    });
    mocked.redeemWechatOaHandoff.mockRejectedValue(error);
    mocked.isUnauthorized.mockReturnValue(true);

    await render();
    await act(async () => undefined);

    expect(mocked.clearCredentialAndRequireLogin).toHaveBeenCalledTimes(1);
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain(
      'wechat_oa_onboarding.errors.expired.title'
    );
  });

  it('restores the session after a refresh that dropped the handoff parameter', async () => {
    mocked.readHandoffToken
      .mockReturnValueOnce(null)
      .mockReturnValue('token-1');
    mocked.redeemWechatOaHandoff.mockResolvedValue({
      token: 'token-1',
      expires_at: '2026-12-02T01:00:00.000Z',
    });
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();
    await act(async () => undefined);

    expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledWith('code-1');
    expect(mocked.dropHandoffParam).toHaveBeenCalledWith('code-1');
    expect(window.history.state).toMatchObject({ wechatOaHandoff: 'code-1' });
    expect(window.location.search).not.toContain('handoff');

    await act(async () => root.unmount());
    // Same tab after a refresh: the URL has no handoff, only the history
    // state carries the code.
    mockSearch = '?mp=1';
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mocked.completeWechatOaOnboarding.mockClear();

    await render();
    await act(async () => undefined);

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain(
      'wechat_oa_onboarding.errors.expired.title'
    );
    expect(container.textContent).toContain('wechat_oa_onboarding.title_bound');
  });

  it('shows the expired copy when the redeem fails', async () => {
    mocked.readHandoffToken.mockReturnValue(null);
    mocked.redeemWechatOaHandoff.mockRejectedValue(new Error('expired'));

    await render();
    await act(async () => undefined);

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.errors.expired.title'
    );
    expect(mocked.storeHandoffToken).not.toHaveBeenCalled();
    expect(mocked.dropHandoffParam).not.toHaveBeenCalled();
    expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
  });

  it('shows the bound success card', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

    await render();

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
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

  it('does not re-post a conflict screen when the page becomes visible', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);

    await render();
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.wechat.conflict_account_title'
    );

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(1);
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

  it('posts only the session token for a social-style completion URL', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      created_personal_space: true,
    });

    await render();

    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.bound_created_desc'
    );
  });

  it('keeps the failure title for a conflict result with a pending assistant row', async () => {
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...conflictAccount,
      assistant: { status: 'select' as const },
    });

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.wechat.conflict_account_title'
    );
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.title_failure'
    );
    expect(container.textContent).not.toContain(
      'wechat_oa_onboarding.title_success'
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

    expect(mocked.rebindWechatOaOnboarding).toHaveBeenCalledWith('token-1');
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

    expect(mocked.restartWechatOaOnboarding).toHaveBeenCalledWith('token-1');
    expect(mocked.switchAccountToOnboarding).toHaveBeenCalledWith(
      'new-token',
      'new-code'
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
    expect(mocked.returnToWechatChat).not.toHaveBeenCalled();
    expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
  });

  it('uses the mini program hint and keeps the return button', async () => {
    mockSearch = '?handoff=code-1&mp=1';
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedSelect);

    await render();

    expect(mocked.prepareMiniProgramReturn).toHaveBeenCalled();
    expect(mocked.prepareWechatCloseWindow).not.toHaveBeenCalled();
    expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.return_hint_mp'
    );
    const button = findButton('wechat_oa_onboarding.return_button');
    expect(button).toBeTruthy();
    await act(async () => button?.click());
    expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);
    expect(mocked.closeWechatWindow).not.toHaveBeenCalled();
  });

  it('uses the mini program mode from the environment', async () => {
    mocked.isMiniProgramEnvironment.mockReturnValue(true);
    mocked.completeWechatOaOnboarding.mockResolvedValue(linkedCreate);

    await render();

    expect(mocked.prepareMiniProgramReturn).toHaveBeenCalled();
    expect(mocked.prepareWechatCloseWindow).not.toHaveBeenCalled();
    expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
    expect(container.textContent).toContain(
      'wechat_oa_onboarding.return_hint_mp'
    );
    const button = findButton('wechat_oa_onboarding.return_button');
    expect(button).toBeTruthy();
    await act(async () => button?.click());
    expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);
    expect(mocked.closeWechatWindow).not.toHaveBeenCalled();
  });

  it('returns to the chat from a mini program error state', async () => {
    mockSearch = '?error=expired&mp=1';
    mocked.completePageError.mockReturnValue('expired');

    await render();

    const button = findButton('wechat_oa_onboarding.return_button');
    expect(button).toBeTruthy();
    await act(async () => button?.click());
    expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);
    expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
    expect(mocked.closeWechatWindow).not.toHaveBeenCalled();
  });

  it('returns to the chat from a mini program conflict state', async () => {
    mockSearch = '?handoff=code-1&mp=1';
    mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.wechat.conflict_account_title'
    );
    expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
    const button = findButton('wechat_oa_onboarding.return_button');
    expect(button).toBeTruthy();
    await act(async () => button?.click());
    expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);
    expect(mocked.closeWechatWindow).not.toHaveBeenCalled();
  });

  it('keeps a blocked result on the H5 card with the return-page button', async () => {
    mockSearch = '?handoff=code-1&mp=1';
    mocked.completeWechatOaOnboarding.mockResolvedValue({
      ...linkedBound,
      assistant: { status: 'blocked' as const },
    });

    await render();

    expect(container.textContent).toContain(
      'wechat_oa_onboarding.assistant.blocked_desc'
    );
    expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
    const button = findButton('wechat_oa_onboarding.return_button');
    expect(button).toBeTruthy();
    await act(async () => button?.click());
    expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);
    expect(mocked.closeWechatWindow).not.toHaveBeenCalled();
  });

  describe('mini program return guard', () => {
    beforeEach(() => {
      mockSearch = '?handoff=code-1&mp=1';
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('coalesces rapid clicks while the redirect is in flight and retries after a false result', async () => {
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedSelect);
      const first = deferred<boolean>();
      mocked.returnToWechatChat
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(true);

      await render();
      const button = findButton('wechat_oa_onboarding.return_button');
      expect(button).toBeTruthy();

      await act(async () => button?.click());
      await act(async () => button?.click());
      expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);

      await act(async () => first.resolve(false));
      await act(async () => undefined);

      await act(async () => button?.click());
      expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(2);
    });

    it('suppresses clicks during the cooldown after an invoked redirect', async () => {
      jest.useFakeTimers();
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedSelect);
      mocked.returnToWechatChat.mockResolvedValue(true);

      await render();
      const button = findButton('wechat_oa_onboarding.return_button');
      expect(button).toBeTruthy();

      await act(async () => button?.click());
      await act(async () => undefined);
      expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);

      await act(async () => button?.click());
      expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);

      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      await act(async () => button?.click());
      expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(2);
    });

    it('clears the return cooldown timer on unmount', async () => {
      jest.useFakeTimers();
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedSelect);
      mocked.returnToWechatChat.mockResolvedValue(true);

      const originalSetTimeout = global.setTimeout;
      const originalClearTimeout = global.clearTimeout;
      let cooldownHandle: ReturnType<typeof setTimeout> | undefined;
      const cleared: Array<ReturnType<typeof setTimeout> | undefined> = [];
      global.setTimeout = ((handler: () => void, ms?: number) => {
        const handle = originalSetTimeout(handler, ms);
        if (ms === 1000) cooldownHandle = handle;
        return handle;
      }) as typeof setTimeout;
      global.clearTimeout = ((handle?: ReturnType<typeof setTimeout>) => {
        cleared.push(handle);
        return originalClearTimeout(handle);
      }) as typeof clearTimeout;

      try {
        await render();
        const button = findButton('wechat_oa_onboarding.return_button');
        expect(button).toBeTruthy();
        await act(async () => button?.click());
        await act(async () => undefined);
        expect(cooldownHandle).toBeDefined();

        await unmountPage();
        expect(cleared).toContain(cooldownHandle);
      } finally {
        global.setTimeout = originalSetTimeout;
        global.clearTimeout = originalClearTimeout;
      }
    });
  });

  describe('native bound result handoff', () => {
    beforeEach(() => {
      mockSearch = '?handoff=code-1&mp=1';
      mocked.buildNativeResultPath.mockReturnValue(RESULT_PATH);
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('auto-redirects bound success to the native result page while the H5 card renders', async () => {
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

      await render();
      await act(async () => undefined);

      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledWith(
        linkedBound,
        'zh-CN',
        { onFail: expect.any(Function) }
      );
      expect(mocked.markNativeResultRedirectKey).toHaveBeenCalledTimes(1);
      expect(mocked.returnToWechatChat).not.toHaveBeenCalled();
      expect(mocked.closeWechatWindow).not.toHaveBeenCalled();
      expect(container.textContent).toContain(
        'wechat_oa_onboarding.title_bound'
      );
      expect(container.textContent).toContain(
        'wechat_oa_onboarding.return_hint_mp'
      );
    });

    it('passes the normalized i18n language, falling back to the lng param', async () => {
      mockLanguage = 'en';
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

      await render();
      await act(async () => undefined);

      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledWith(
        linkedBound,
        'en',
        { onFail: expect.any(Function) }
      );

      await unmountPage();
      storedRedirectKey = null;
      mockLanguage = undefined;
      mockSearch = '?handoff=code-1&lng=en&mp=1';
      mocked.redirectToMiniProgramResult.mockClear();

      await render();
      await act(async () => undefined);

      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledWith(
        linkedBound,
        'en',
        { onFail: expect.any(Function) }
      );
    });

    it('redirects the same result at most once per tab but a new handoff redirects again', async () => {
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

      await render();
      await act(async () => undefined);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);

      await unmountPage();
      await render();
      await act(async () => undefined);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);

      await unmountPage();
      storedRedirectKey = null;
      mockSearch = '?handoff=code-2&mp=1';
      await render();
      await act(async () => undefined);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(2);
    });

    it('clears the tab key on fail and lets the return button retry', async () => {
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

      await render();
      await act(async () => undefined);
      const key = storedRedirectKey;
      expect(key).toEqual(expect.any(String));
      const options = mocked.redirectToMiniProgramResult.mock.calls[0][2];
      expect(options?.onFail).toEqual(expect.any(Function));

      await act(async () => options?.onFail?.());

      expect(storedRedirectKey).toBeNull();
      expect(mocked.clearNativeResultRedirectKey).toHaveBeenCalledWith(key);
      expect(container.textContent).toContain(
        'wechat_oa_onboarding.title_bound'
      );

      const button = findButton('wechat_oa_onboarding.return_button');
      expect(button).toBeTruthy();
      await act(async () => button?.click());
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(2);
      expect(mocked.returnToWechatChat).not.toHaveBeenCalled();
    });

    it('keeps the card and retries when the bound redirect returns false', async () => {
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);
      mocked.redirectToMiniProgramResult.mockResolvedValue(false);

      await render();
      await act(async () => undefined);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);
      expect(container.textContent).toContain(
        'wechat_oa_onboarding.title_bound'
      );

      const button = findButton('wechat_oa_onboarding.return_button');
      expect(button).toBeTruthy();
      await act(async () => button?.click());
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(2);
      expect(mocked.returnToWechatChat).not.toHaveBeenCalled();
    });

    it('falls back to the return page when the bound path is over cap', async () => {
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);
      mocked.buildNativeResultPath.mockReturnValue(null);

      await render();
      await act(async () => undefined);

      expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
      expect(mocked.markNativeResultRedirectKey).not.toHaveBeenCalled();
      expect(container.textContent).toContain(
        'wechat_oa_onboarding.title_bound'
      );

      const button = findButton('wechat_oa_onboarding.return_button');
      expect(button).toBeTruthy();
      await act(async () => button?.click());
      expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);
      expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
    });

    it.each([
      ['select', linkedSelect],
      ['create', linkedCreate],
    ] as const)(
      'does not auto-redirect %s results and uses the return page',
      async (_status, result) => {
        mocked.completeWechatOaOnboarding.mockResolvedValue(result);

        await render();
        await act(async () => undefined);

        expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
        const button = findButton('wechat_oa_onboarding.return_button');
        expect(button).toBeTruthy();
        await act(async () => button?.click());
        expect(mocked.returnToWechatChat).toHaveBeenCalledTimes(1);
        expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();
      }
    );

    it('redirects natively when a visibility refresh turns select into bound', async () => {
      mocked.completeWechatOaOnboarding
        .mockResolvedValueOnce(linkedSelect)
        .mockResolvedValueOnce(linkedBound);

      await render();
      await act(async () => undefined);
      expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();

      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'visible',
      });
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await act(async () => undefined);

      expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(2);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledWith(
        linkedBound,
        'zh-CN',
        { onFail: expect.any(Function) }
      );
    });

    it('redirects natively when a rebind succeeds with bound', async () => {
      mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);

      await render();
      await act(async () => undefined);
      expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();

      const bind = findButton('wechat_oa_onboarding.wechat.bind_current');
      expect(bind).toBeTruthy();
      await act(async () => bind?.click());
      await act(async () => undefined);

      expect(mocked.rebindWechatOaOnboarding).toHaveBeenCalledTimes(1);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledWith(
        linkedBound,
        'zh-CN',
        { onFail: expect.any(Function) }
      );
    });

    it('redirects natively when a retry succeeds with bound', async () => {
      mocked.completeWechatOaOnboarding
        .mockRejectedValueOnce(new Error('boom'))
        .mockResolvedValueOnce(linkedBound);
      mocked.completionFailure.mockReturnValue('unavailable');

      await render();
      await act(async () => undefined);
      expect(mocked.redirectToMiniProgramResult).not.toHaveBeenCalled();

      const retry = findButton('wechat_oa_onboarding.wechat.retry');
      expect(retry).toBeTruthy();
      await act(async () => retry?.click());
      await act(async () => undefined);

      expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(2);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledWith(
        linkedBound,
        'zh-CN',
        { onFail: expect.any(Function) }
      );
    });

    it('shares the in-flight guard between the auto redirect and the return button', async () => {
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);
      const first = deferred<boolean>();
      mocked.redirectToMiniProgramResult
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce(true);

      await render();
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);

      const button = findButton('wechat_oa_onboarding.return_button');
      expect(button).toBeTruthy();
      await act(async () => button?.click());
      await act(async () => button?.click());
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);

      await act(async () => first.resolve(false));
      await act(async () => undefined);
      await act(async () => button?.click());
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(2);
    });

    it('suppresses return clicks during the cooldown after a bound redirect', async () => {
      jest.useFakeTimers();
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);
      mocked.redirectToMiniProgramResult.mockResolvedValue(true);

      await render();
      await act(async () => undefined);
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);

      const button = findButton('wechat_oa_onboarding.return_button');
      expect(button).toBeTruthy();
      await act(async () => button?.click());
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(1);

      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      await act(async () => button?.click());
      expect(mocked.redirectToMiniProgramResult).toHaveBeenCalledTimes(2);
    });

    it('clears the bound result cooldown timer on unmount', async () => {
      jest.useFakeTimers();
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);
      mocked.redirectToMiniProgramResult.mockResolvedValue(true);

      const originalSetTimeout = global.setTimeout;
      const originalClearTimeout = global.clearTimeout;
      let cooldownHandle: ReturnType<typeof setTimeout> | undefined;
      const cleared: Array<ReturnType<typeof setTimeout> | undefined> = [];
      global.setTimeout = ((handler: () => void, ms?: number) => {
        const handle = originalSetTimeout(handler, ms);
        if (ms === 1000) cooldownHandle = handle;
        return handle;
      }) as typeof setTimeout;
      global.clearTimeout = ((handle?: ReturnType<typeof setTimeout>) => {
        cleared.push(handle);
        return originalClearTimeout(handle);
      }) as typeof clearTimeout;

      try {
        await render();
        await act(async () => undefined);
        expect(cooldownHandle).toBeDefined();

        await unmountPage();
        expect(cleared).toContain(cooldownHandle);
      } finally {
        global.setTimeout = originalSetTimeout;
        global.clearTimeout = originalClearTimeout;
      }
    });
  });

  describe('unmount lifecycle', () => {
    it('does not redeem when the exchange resolves after unmount', async () => {
      const exchange = deferred<string>();
      let exchangeSignal: AbortSignal | undefined;
      mocked.establishServerSession.mockImplementation(
        (signal?: AbortSignal) => {
          exchangeSignal = signal;
          return exchange.promise;
        }
      );
      // The exchange is the only barrier before the redeem, so this must not
      // take the cached-token path.
      mocked.readHandoffToken.mockReturnValue(null);
      mocked.isHandoffRedeemed.mockReturnValue(false);

      await render();
      expect(mocked.establishServerSession).toHaveBeenCalledTimes(1);

      await unmountPage();
      expect(exchangeSignal?.aborted).toBe(true);

      await act(async () => exchange.resolve('user-a'));
      await act(async () => undefined);

      expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
      expect(mocked.storeHandoffToken).not.toHaveBeenCalled();
      expect(mocked.markHandoffRedeemed).not.toHaveBeenCalled();
      expect(mocked.dropHandoffParam).not.toHaveBeenCalled();
      expect(window.history.state).toBeNull();
      expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
      expect(mocked.clearCredentialAndRequireLogin).not.toHaveBeenCalled();
    });

    it('records the handoff recovery when the redeem succeeds after unmount', async () => {
      const redeem = deferred<{ token: string; expires_at: string }>();
      mocked.readHandoffToken.mockReturnValue(null);
      mocked.isHandoffRedeemed.mockReturnValue(false);
      mocked.redeemWechatOaHandoff.mockReturnValue(redeem.promise);

      await render();
      await act(async () => undefined);
      expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledTimes(1);

      await unmountPage();
      await act(async () =>
        redeem.resolve({
          token: 'token-2',
          expires_at: '2026-12-02T01:00:00.000Z',
        })
      );
      await act(async () => undefined);

      // The server consumed the code, so the per-code record is kept for a
      // same-tab return; only the page-level effects are skipped.
      expect(mocked.storeHandoffToken).toHaveBeenCalledWith(
        'code-1',
        'token-2'
      );
      expect(mocked.markHandoffRedeemed).toHaveBeenCalledWith('code-1');
      expect(mocked.dropHandoffParam).not.toHaveBeenCalled();
      expect(window.history.state).toBeNull();
      expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
      expect(mocked.clearCredentialAndRequireLogin).not.toHaveBeenCalled();
    });

    it('marks a consumed code when the redeem fails after unmount with a cached token', async () => {
      const redeem = deferred<never>();
      mocked.readHandoffToken.mockReturnValue('token-1');
      mocked.isHandoffRedeemed.mockReturnValue(false);
      mocked.redeemWechatOaHandoff.mockReturnValue(redeem.promise);

      await render();
      await act(async () => undefined);
      expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledTimes(1);

      await unmountPage();
      await act(async () => redeem.reject(new Error('network')));
      await act(async () => undefined);

      expect(mocked.markHandoffRedeemed).toHaveBeenCalledWith('code-1');
      expect(mocked.storeHandoffToken).not.toHaveBeenCalled();
      expect(mocked.dropHandoffParam).not.toHaveBeenCalled();
      expect(window.history.state).toBeNull();
      expect(mocked.completeWechatOaOnboarding).not.toHaveBeenCalled();
      expect(mocked.clearCredentialAndRequireLogin).not.toHaveBeenCalled();
    });

    it('records nothing when a redeem 401 lands after unmount', async () => {
      const redeem = deferred<never>();
      mocked.readHandoffToken.mockReturnValue(null);
      mocked.isHandoffRedeemed.mockReturnValue(false);
      mocked.redeemWechatOaHandoff.mockReturnValue(redeem.promise);
      mocked.isUnauthorized.mockImplementation(
        cause =>
          (cause as { response?: { status?: number } })?.response?.status ===
          401
      );

      await render();
      await act(async () => undefined);
      expect(mocked.redeemWechatOaHandoff).toHaveBeenCalledTimes(1);

      await unmountPage();
      await act(async () =>
        redeem.reject(
          Object.assign(new Error('unauthorized'), {
            response: { status: 401 },
          })
        )
      );
      await act(async () => undefined);

      expect(mocked.storeHandoffToken).not.toHaveBeenCalled();
      expect(mocked.markHandoffRedeemed).not.toHaveBeenCalled();
      expect(mocked.dropHandoffParam).not.toHaveBeenCalled();
      expect(mocked.clearCredentialAndRequireLogin).not.toHaveBeenCalled();
    });

    it('ignores a completion 401 that lands after unmount', async () => {
      const completion = deferred<never>();
      mocked.completeWechatOaOnboarding.mockReturnValue(completion.promise);
      mocked.isUnauthorized.mockImplementation(
        cause =>
          (cause as { response?: { status?: number } })?.response?.status ===
          401
      );

      await render();
      await act(async () => undefined);
      expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(1);

      await unmountPage();
      await act(async () =>
        completion.reject(
          Object.assign(new Error('unauthorized'), {
            response: { status: 401 },
          })
        )
      );
      await act(async () => undefined);

      expect(mocked.clearCredentialAndRequireLogin).not.toHaveBeenCalled();
    });

    it('ignores a rebind 401 that lands after unmount', async () => {
      const rebindPromise = deferred<never>();
      mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);
      mocked.rebindWechatOaOnboarding.mockReturnValue(rebindPromise.promise);
      mocked.isUnauthorized.mockImplementation(
        cause =>
          (cause as { response?: { status?: number } })?.response?.status ===
          401
      );

      await render();
      const bind = findButton('wechat_oa_onboarding.wechat.bind_current');
      expect(bind).toBeTruthy();
      await act(async () => bind?.click());
      expect(mocked.rebindWechatOaOnboarding).toHaveBeenCalledTimes(1);

      await unmountPage();
      await act(async () =>
        rebindPromise.reject(
          Object.assign(new Error('unauthorized'), {
            response: { status: 401 },
          })
        )
      );
      await act(async () => undefined);

      expect(mocked.clearCredentialAndRequireLogin).not.toHaveBeenCalled();
    });

    it('ignores a visibility refresh 401 that lands after unmount', async () => {
      const refresh = deferred<never>();
      mocked.completeWechatOaOnboarding
        .mockResolvedValueOnce({
          ...linkedBound,
          assistant: { status: 'select' as const },
        })
        .mockReturnValueOnce(refresh.promise);
      mocked.isUnauthorized.mockImplementation(
        cause =>
          (cause as { response?: { status?: number } })?.response?.status ===
          401
      );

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

      await unmountPage();
      await act(async () =>
        refresh.reject(
          Object.assign(new Error('unauthorized'), {
            response: { status: 401 },
          })
        )
      );
      await act(async () => undefined);

      expect(mocked.clearCredentialAndRequireLogin).not.toHaveBeenCalled();
    });

    it('does not switch accounts when the restart resolves after unmount', async () => {
      const restart = deferred<{
        token: string;
        expires_at: string;
        handoff: string;
      }>();
      mocked.completeWechatOaOnboarding.mockResolvedValue(conflictAccount);
      mocked.restartWechatOaOnboarding.mockReturnValue(restart.promise);

      await render();
      const switchButton = findButton(
        'wechat_oa_onboarding.wechat.switch_account'
      );
      expect(switchButton).toBeTruthy();
      await act(async () => switchButton?.click());
      expect(mocked.restartWechatOaOnboarding).toHaveBeenCalledTimes(1);

      await unmountPage();
      await act(async () =>
        restart.resolve({
          token: 'new-token',
          expires_at: '2026-12-02T01:00:00.000Z',
          handoff: 'new-code',
        })
      );
      await act(async () => undefined);

      expect(mocked.switchAccountToOnboarding).not.toHaveBeenCalled();
    });

    it('runs the flow on a fresh remount after an abandoned exchange', async () => {
      const abandoned = deferred<string>();
      mocked.establishServerSession.mockReturnValueOnce(abandoned.promise);

      await render();
      expect(mocked.establishServerSession).toHaveBeenCalledTimes(1);

      await unmountPage();
      mocked.completeWechatOaOnboarding.mockResolvedValue(linkedBound);

      await render();
      await act(async () => undefined);

      expect(mocked.establishServerSession).toHaveBeenCalledTimes(2);
      expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(1);
      expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledWith('token-1');
      expect(container.textContent).toContain(
        'wechat_oa_onboarding.title_bound'
      );

      await act(async () => abandoned.resolve('user-a'));
      await act(async () => undefined);

      expect(mocked.completeWechatOaOnboarding).toHaveBeenCalledTimes(1);
      expect(mocked.redeemWechatOaHandoff).not.toHaveBeenCalled();
    });
  });
});
