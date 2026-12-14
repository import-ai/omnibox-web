/** @jest-environment jsdom */
import { observeAppleAuthorization } from './appleAuthorizationWindow';
import { captureDialogOpen } from './dialogAnalytics';
jest.mock('./dialogAnalytics', () => ({ captureDialogOpen: jest.fn() }));

it('counts an observable popup and leaves blocked attempts and SDK failures alone', () => {
  const open = jest.spyOn(window, 'open').mockReturnValue(null);
  try {
    observeAppleAuthorization('login', () => window.open());
    expect(captureDialogOpen).not.toHaveBeenCalled();
    open.mockReturnValue({ closed: false } as Window);
    observeAppleAuthorization('bind', () => window.open());
    expect(captureDialogOpen).toHaveBeenCalledWith(
      'apple_authorization_dialog',
      { mode: 'bind' }
    );
    expect(() =>
      observeAppleAuthorization('register', () => {
        throw new Error('SDK unavailable');
      })
    ).toThrow('SDK unavailable');
    expect(window.open).toBe(open);
    expect(captureDialogOpen).toHaveBeenCalledTimes(1);
  } finally {
    open.mockRestore();
  }
});
