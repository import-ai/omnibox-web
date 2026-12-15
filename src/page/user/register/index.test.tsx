/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import RegisterPage from './index';

const navigate = jest.fn();
let searchParams = new URLSearchParams();

jest.mock('@/lib/productAnalytics', () => ({ captureAuthButton: jest.fn() }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-router-dom', () => ({
  useNavigate: () => navigate,
  useSearchParams: () => [searchParams],
}));
jest.mock('@/components/tooltip', () => ({
  TooltipProvider: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('../AgreementConsent', () => ({
  AgreementCheckbox: () => null,
  AgreementConsentProvider: ({ children }: { children?: ReactNode }) =>
    children,
}));
jest.mock('../apple', () => () => null);
jest.mock('../available', () => ({ Available: () => null }));
jest.mock('../email', () => () => null);
jest.mock('../google', () => () => null);
jest.mock('../phone', () => () => null);
jest.mock('../wechat', () => () => null);
jest.mock('../wechat/h5WechatAuthSync', () => ({
  useH5WechatAuthPoll: jest.fn(),
}));
jest.mock('../wechat/Scan', () => () => null);
jest.mock('../WrapperPage', () => ({
  __esModule: true,
  default: ({ children }: { children?: ReactNode }) => children,
}));
jest.mock('./RegisterForm', () => ({
  RegisterForm: () => <div data-testid="register-form" />,
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const completionTarget = '/user/auth/wechat-oa/complete?handoff=code-1&mp=1';

function onboardingParams() {
  return new URLSearchParams(
    `redirect=${encodeURIComponent(completionTarget)}`
  );
}

describe('RegisterPage stored credential redirect', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('uid', 'user-1');
    searchParams = new URLSearchParams();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('renders the form for a uid-only leftover with an onboarding redirect', async () => {
    searchParams = onboardingParams();

    await act(async () => root.render(<RegisterPage />));

    expect(
      container.querySelector('[data-testid="register-form"]')
    ).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('opens the onboarding completion with a stored credential', async () => {
    localStorage.setItem('token', 'token-1');
    searchParams = onboardingParams();

    await act(async () => root.render(<RegisterPage />));

    expect(navigate).toHaveBeenCalledWith(completionTarget, { replace: true });
  });

  it('keeps a visitor without a credential on the sign-up form', async () => {
    localStorage.clear();
    searchParams = onboardingParams();

    await act(async () => root.render(<RegisterPage />));

    expect(
      container.querySelector('[data-testid="register-form"]')
    ).not.toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });
});
