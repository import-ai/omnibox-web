/** @jest-environment jsdom */
import { ReadableStream } from 'node:stream/web';
import { TextDecoder, TextEncoder } from 'node:util';

import type { AxiosAdapter } from 'axios';
import posthog from 'posthog-js';

import { removeGlobalCredential } from '@/page/user/util';

import request, { http } from './request';
import { requestErrorEventId } from './requestErrorEvent';
import { createStreamTransport } from './streamTransport';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(() => ({ uuid: 'u' })),
}));
jest.mock('lodash-es', () => ({
  isUndefined: (value: unknown) => value === undefined,
}));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));
jest.mock('i18next', () => ({
  __esModule: true,
  default: { t: (key: string) => key },
}));
jest.mock('@/const', () => ({ API_BASE_URL: '/api/v1' }));
jest.mock('@/page/user/util', () => ({ removeGlobalCredential: jest.fn() }));
jest.mock('@/lib/detectLanguage', () => ({
  detectBrowserLanguage: () => 'en',
}));
Object.assign(globalThis, { TextDecoder, TextEncoder });
const capture = posthog.capture as jest.Mock;
const ended = () =>
  capture.mock.calls
    .filter(([event]) => event === 'api_request_ended')
    .map(([, props]) => props);

const ok: AxiosAdapter = async config => ({
  data: {},
  status: 201,
  statusText: 'Created',
  headers: {},
  config,
});

beforeEach(() => capture.mockClear());

it('records write requests with their route, status and parent click', async () => {
  await http.get('/namespaces/n1/resources', { adapter: ok, mute: true });
  await http.post(
    '/namespaces/DfteR9/resources?x=1',
    {},
    { adapter: ok, posthogEventId: 'click-1' }
  );
  await http.post('/trace', {}, { adapter: ok });
  await expect(
    http.delete('/api-keys/Key12', {
      mute: true,
      adapter: async config =>
        Promise.reject({
          status: 409,
          response: { status: 409, data: {} },
          config,
        }),
    })
  ).rejects.toBeTruthy();
  await expect(
    request.put('/user/option', {}, {
      mute: true,
      adapter: async (config: unknown) =>
        Promise.reject(
          Object.assign(new Error('timeout'), { code: 'ECONNABORTED', config })
        ),
    } as never)
  ).rejects.toBeTruthy();
  expect(
    ended().map(p => [
      p.http_request_method,
      p.http_route,
      p.http_response_status_code,
      p.outcome,
      p.error_type,
      p.parent_event_id,
      p.transport,
    ])
  ).toEqual([
    [
      'POST',
      '/namespaces/:id/resources',
      201,
      'ok',
      undefined,
      'click-1',
      'http',
    ],
    ['DELETE', '/api-keys/:id', 409, 'error', 'http_409', undefined, 'http'],
    ['PUT', '/user/option', undefined, 'timeout', 'timeout', undefined, 'http'],
  ]);
  expect(typeof ended()[0].duration_ms).toBe('number');
});

it.each([201, 401])(
  'ignores a late feedback response (%i) after an account switch',
  async status => {
    let user = 'A';
    const result = http.put(
      '/namespaces/n/conversations/c/messages/m/feedback',
      { state: 'like' },
      {
        mute: true,
        traceScopeValid: () => user === 'A',
        adapter: async config => {
          user = 'B';
          if (status === 401) {
            return Promise.reject({
              config,
              response: { status, data: { code: 'invalid_token' } },
            });
          }
          return ok(config);
        },
      }
    );
    await expect(result).rejects.toMatchObject({ code: 'ERR_CANCELED' });
    expect(removeGlobalCredential).not.toHaveBeenCalled();
    expect(ended()).toHaveLength(0);
  }
);

it('records stream requests once they end', async () => {
  const encoder = new TextEncoder();
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {}\n'));
        controller.close();
      },
    }),
  }) as never;
  const transport = createStreamTransport(
    '/api/v1/namespaces/n1/wizard/ask',
    { conversation_id: 'c' },
    async () => undefined,
    '/api/v1/cancel',
    undefined,
    'click-2'
  );
  await transport.start();
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status: 402,
    json: async () => ({}),
  }) as never;
  await expect(transport.start()).rejects.toBeTruthy();
  expect(
    ended().map(p => [
      p.http_route,
      p.transport,
      p.outcome,
      p.error_type,
      p.parent_event_id,
    ])
  ).toEqual([
    ['/namespaces/:id/wizard/ask', 'stream', 'ok', undefined, 'click-2'],
    ['/namespaces/:id/wizard/ask', 'stream', 'error', 'http_402', 'click-2'],
  ]);
});

it('finds the request event behind an error, also when it was wrapped', async () => {
  capture.mockReturnValueOnce({ uuid: 'request-1' });
  const error = await http
    .post(
      '/namespaces/n1/resources',
      {},
      {
        mute: true,
        adapter: async config =>
          Promise.reject(
            Object.assign(new Error('full'), {
              status: 422,
              response: { status: 422, data: {} },
              config,
            })
          ),
      }
    )
    .catch(reason => reason);
  expect(requestErrorEventId(error)).toBe('request-1');
  expect(
    requestErrorEventId(Object.assign(new Error('full'), { cause: error }))
  ).toBe('request-1');
  expect(requestErrorEventId(new Error('other'))).toBeUndefined();
  expect(requestErrorEventId(undefined)).toBeUndefined();
});

it('links each feedback write to its click and excludes confirmation reads', async () => {
  const base = '/namespaces/space/conversations/chat/messages';
  const eventId = '01941f66-f431-7362-a36e-72a2241ea6df';
  const exposureId = '64f546c3-714a-4533-a402-2fe647c5ca99';
  await http.put(
    base + '/answer/feedback',
    { state: 'like', operation_id: 'one' },
    {
      params: { expected_revision: 0 },
      posthogEventId: eventId,
      headers: {
        'X-Client-Version': '41f6ac210',
        'X-PostHog-Exposure-Id': exposureId,
      },
      adapter: async config => {
        expect(config.headers.get('x-client-platform')).toBe('web');
        expect(config.headers.get('x-client-version')).toBe('41f6ac210');
        expect(config.headers.get('x-posthog-event-id')).toBe(eventId);
        expect(config.headers.get('x-posthog-exposure-id')).toBe(exposureId);
        return ok(config);
      },
    }
  );
  await http.get(base + '/details', { params: { ids: 'answer' }, adapter: ok });
  expect(ended()).toHaveLength(1);
  expect(ended()[0]).toMatchObject({
    http_request_method: 'PUT',
    http_route: '/namespaces/:id/conversations/:id/messages/:id/feedback',
    parent_event_id: eventId,
    outcome: 'ok',
  });
});
