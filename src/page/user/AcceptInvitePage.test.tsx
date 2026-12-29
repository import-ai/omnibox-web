/** @jest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { captureRegistration } from '@/lib/businessEvents';
import { http } from '@/lib/request';
import { registerInviteAfterLogin } from '@/page/inviteReferral/registration';

import AcceptInvitePage from './AcceptInvitePage';

jest.mock('@/lib/request', () => ({ http: { post: jest.fn() } }));
jest.mock('@/lib/businessEvents', () => ({ captureRegistration: jest.fn() }));
jest.mock('@/lib/trackButtonClick', () => ({}));
jest.mock('@/page/inviteReferral/registration', () => ({
  registerInviteAfterLogin: jest.fn(),
}));
jest.mock('@/page/user/util', () => ({ setGlobalCredential: jest.fn() }));
jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  useSearchParams: () => [new URLSearchParams('token=test')],
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('./MetaPage', () => () => null);
jest.mock('./WrapperPage', () => () => null);

test.each([true, false])(
  'reports only a new namespace signup (new=%s)',
  async is_new_user => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    jest.clearAllMocks();
    const session = { id: 'user', is_new_user, namespaceId: 'space' };
    jest.mocked(http.post).mockResolvedValueOnce(session);
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<AcceptInvitePage />));
    expect(registerInviteAfterLogin).toHaveBeenCalledWith(is_new_user, 'user', {
      code: '',
      source: 'manual',
    });
    expect(captureRegistration).toHaveBeenCalledTimes(is_new_user ? 1 : 0);
    if (is_new_user)
      expect(captureRegistration).toHaveBeenCalledWith(
        session,
        'namespace_invite'
      );
    await act(() => root.unmount());
  }
);
