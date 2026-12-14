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
  fetchMock.mockResolvedValueOnce(reply({ session }));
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

it.each([null, 'stale-token-a'])(
  'reuses a B cookie with local bearer %s',
  async token => {
    if (token) {
      localStorage.setItem('uid', 'user-a');
      localStorage.setItem('token', token);
    }
    jest.mocked(readSessionUser).mockResolvedValue('user-b');
    fetchMock.mockResolvedValueOnce(reply({ session }));

    await completeClipSignIn('jump', 'proof');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('uid')).toBe('user-b');
    expect(localStorage.getItem('token')).toBeNull();
    expect(takeClipAccountSwitch(path, 'user-b')).toBeNull();
  }
);

it.each([null, 'user-a', 'user-b'])(
  'uses only a verified bearer identity when there is no cookie (%s)',
  async bearerUser => {
    localStorage.setItem('uid', 'user-a');
    localStorage.setItem('token', 'original-token');
    jest
      .mocked(readSessionUser)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(bearerUser);
    fetchMock
      .mockResolvedValueOnce(reply({ session }))
      .mockResolvedValueOnce(reply({}));

    await completeClipSignIn('jump', 'proof');

    expect(readSessionUser).toHaveBeenLastCalledWith(
      expect.anything(),
      'original-token'
    );
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/auth/session',
      expect.objectContaining({
        headers: {
          Authorization: `Bearer ${bearerUser === 'user-b' ? 'original-token' : 'token-b'}`,
        },
      })
    );
    expect(takeClipAccountSwitch(path, 'user-b')).toBe(
      bearerUser === 'user-a' ? 'Bo' : null
    );
  }
);

it('does not consume the code or alter credentials when session verification fails', async () => {
  existingAccount('user-a', 'token-a');
  jest
    .mocked(readSessionUser)
    .mockRejectedValueOnce(new Error('session unavailable'));
  await expect(completeClipSignIn('jump', 'proof')).rejects.toThrow(
    'session unavailable'
  );
  expect(fetchMock).not.toHaveBeenCalled();
  expect(localStorage.getItem('uid')).toBe('user-a');
  expect(localStorage.getItem('token')).toBe('token-a');
});

it.each([200, 401])(
  'falls back once without redeeming again when the old B bearer expires (fresh exchange %s)',
  async status => {
    localStorage.setItem('uid', 'user-b');
    localStorage.setItem('token', 'expiring-b');
    jest
      .mocked(readSessionUser)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('user-b');
    fetchMock
      .mockResolvedValueOnce(reply({ session }))
      .mockResolvedValueOnce(reply({}, 401))
      .mockResolvedValueOnce(reply({ uid: 'user-b' }, status));

    const signIn = completeClipSignIn('jump', 'proof');
    if (status === 200) {
      await expect(signIn).resolves.toBe(`${path}?from=wechat-mp`);
    } else {
      await expect(signIn).rejects.toThrow('Could not establish clip session');
    }

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/wechat-oa/clip-login/redeem',
      '/api/v1/auth/session',
      '/api/v1/auth/session',
    ]);
    expect(
      fetchMock.mock.calls
        .slice(1)
        .map(([, config]) => config.headers.Authorization)
    ).toEqual(['Bearer expiring-b', 'Bearer token-b']);
    expect(localStorage.getItem('token')).toBe(
      status === 200 ? 'token-b' : 'expiring-b'
    );
    expect(takeClipAccountSwitch(path, 'user-b')).toBeNull();
  }
);

it('opens a persistent clip for the current authorized account without switching', async () => {
  existingAccount('user-a', 'token-a');
  const code = 'v3.' + 'A'.repeat(43);
  fetchMock.mockResolvedValueOnce(
    reply({ target: { namespace_id: 'namespace', resource_id: 'resource' } })
  );
  await expect(completeClipSignIn(code, null)).resolves.toBe(
    `${path}?from=wechat-mp`
  );
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe(
    '/api/v1/wechat-oa/clip-login/resolve'
  );
  expect(localStorage.getItem('uid')).toBe('user-a');
});

it('uses verified redemption if the current account cannot view the clip', async () => {
  existingAccount('user-a', 'token-a');
  fetchMock
    .mockResolvedValueOnce(reply({ target: null }))
    .mockResolvedValueOnce(reply({ session: null }));
  await expect(
    completeClipSignIn('v3.' + 'A'.repeat(43), 'proof')
  ).rejects.toThrow();
  expect(localStorage.getItem('uid')).toBe('user-a');
  expect(fetchMock.mock.calls[1][0]).toBe(
    '/api/v1/wechat-oa/clip-login/redeem'
  );
});
