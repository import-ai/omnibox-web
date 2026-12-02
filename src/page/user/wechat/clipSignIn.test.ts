/** @jest-environment jsdom */

import { readSessionUser } from '../session';
import { takeClipAccountSwitch } from './clipAccountSwitch';
import { completeClipSignIn } from './clipSignIn';

jest.mock('@/const', () => ({ API_BASE_URL: '/api/v1' }));

jest.mock('../session', () => ({ readSessionUser: jest.fn() }));

const session = {
  id: 'user-b',
  access_token: 'token-b',
  nickname: 'Bo',
  namespace_id: 'namespace',
  resource_id: 'resource',
};
const path = '/namespace/resource';
const fetchMock = jest.fn();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  jest.mocked(readSessionUser).mockReset().mockResolvedValue(null);
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});

function reply(data: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => data };
}

function existingAccount(id: string, token: string) {
  localStorage.setItem('uid', id);
  localStorage.setItem('token', token);
  jest.mocked(readSessionUser).mockResolvedValue(id);
}

it('signs a guest in and opens the resource without announcing a switch', async () => {
  fetchMock
    .mockResolvedValueOnce(reply({ session }))
    .mockResolvedValueOnce(reply({}));
  await expect(completeClipSignIn('jump', 'proof')).resolves.toBe(
    `${path}?from=wechat-mp`
  );
  expect(localStorage.getItem('uid')).toBe('user-b');
  expect(takeClipAccountSwitch(path, 'user-b')).toBeNull();
});

it('switches only after the server session succeeds and announces it once', async () => {
  existingAccount('user-a', 'token-a');
  fetchMock
    .mockResolvedValueOnce(reply({ session }))
    .mockImplementationOnce(async () => {
      expect(localStorage.getItem('uid')).toBe('user-a');
      return reply({});
    });
  await completeClipSignIn('jump', 'proof');
  expect(localStorage.getItem('uid')).toBe('user-b');
  expect(takeClipAccountSwitch('/other', 'user-b')).toBeNull();
  expect(takeClipAccountSwitch(path, 'user-b')).toBe('Bo');
  expect(takeClipAccountSwitch(path, 'user-b')).toBeNull();
});

it('reuses an existing valid session for the correct account', async () => {
  existingAccount('user-b', 'existing-token-b');
  fetchMock
    .mockResolvedValueOnce(reply({ session }))
    .mockResolvedValueOnce(reply({ id: 'user-b' }));
  await completeClipSignIn('jump', 'proof');
  expect(localStorage.getItem('token')).toBe('existing-token-b');
  expect(fetchMock.mock.calls.map(([url]) => url)).not.toContain(
    '/api/v1/auth/session'
  );
  expect(takeClipAccountSwitch(path, 'user-b')).toBeNull();
});

it.each([null, session])(
  'retains the old account when authentication fails',
  async result => {
    existingAccount('user-a', 'token-a');
    fetchMock
      .mockResolvedValueOnce(reply({ session: result }))
      .mockResolvedValueOnce(reply({}, 401));
    await expect(completeClipSignIn('jump', 'proof')).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(result ? 2 : 1);
    expect(localStorage.getItem('uid')).toBe('user-a');
    expect(localStorage.getItem('token')).toBe('token-a');
    expect(takeClipAccountSwitch(path, 'user-b')).toBeNull();
  }
);

it('retries transient cookie failures without redeeming the jump code again', async () => {
  existingAccount('user-a', 'token-a');
  fetchMock
    .mockResolvedValueOnce(reply({ session }))
    .mockRejectedValueOnce(new TypeError('network unavailable'))
    .mockResolvedValueOnce(reply({}, 503))
    .mockImplementationOnce(async () => {
      expect(localStorage.getItem('uid')).toBe('user-a');
      return reply({});
    });
  await expect(completeClipSignIn('jump', 'proof')).resolves.toBe(
    `${path}?from=wechat-mp`
  );
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/wechat-oa/clip-login/redeem',
    '/api/v1/auth/session',
    '/api/v1/auth/session',
    '/api/v1/auth/session',
  ]);
  expect(localStorage.getItem('uid')).toBe('user-b');
});
