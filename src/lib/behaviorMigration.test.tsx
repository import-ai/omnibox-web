/** @jest-environment jsdom */

import posthog from 'posthog-js';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import type { BehaviorProps } from './behaviorEngine';
import {
  configureBehaviorMigration,
  inMigrationGroup,
} from './behaviorMigration';
import {
  behaviorRequestHeaders,
  captureBehaviorCorrelation,
  restoreBehaviorHeaders,
} from './behaviorRequest';
import {
  behavior,
  configureBehaviorTracking,
  useBehaviorSurface,
} from './behaviorTracking';
import { beginBusinessAction } from './businessEvents';
import { beginChat, beginHomeChat, finishChat } from './chatBusinessEvents';
import { http } from './request';
import {
  discardResourceDraft,
  recordEditorInput,
  resourceWrite,
  startResourceDraft,
  trackFileAddition,
} from './resourceBusinessEvents';

jest.mock('@/const', () => ({ API_BASE_URL: '/api/v1' }));
jest.mock('lodash-es', () => ({
  isUndefined: (value: unknown) => value === undefined,
}));
jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(),
  get_property: jest.fn(),
}));
jest.mock('./pageViews', () => ({ currentProductPage: () => undefined }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const send = jest.fn<Promise<void>, [string, BehaviorProps]>(async () => {});
const captured = jest.mocked(posthog.capture);
const common = {
  origin_platform: 'web',
  client_version: 'v1',
  client_build: 'abc123',
  contract_version: 1,
  migration_group: 'shadow',
};
const adapter = jest.fn(async config => ({
  config,
  headers: {},
  status: 200,
  statusText: 'OK',
  data: { id: 'r' },
}));
const base = '/namespaces/n/resources';
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem('uid', 'user');
  jest.useFakeTimers({ now: Date.parse('2026-12-18T15:59:59Z') });
  configureBehaviorMigration(100, 'v1', 'abc123');
  configureBehaviorTracking(true, send);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.useRealTimers();
  behavior.visits.forEach(visit => visit.discard());
});

test('shares the exact segments across midnight, focus switches, duplicate pagehide and route changes', async () => {
  let focused = true;
  jest.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  function Page({ target }: { target: string }) {
    useBehaviorSurface({
      scope: 'global',
      target,
      exposure: false,
      props: { content: 'secret', finger: 'secret', failure_reason: 'secret' },
    });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  const render = async (target: string) =>
    act(async () => {
      root.render(<Page target={target} />);
      jest.runAllTicks();
    });
  await render('app');
  jest.advanceTimersByTime(1500);
  focused = false;
  window.dispatchEvent(new Event('blur'));
  document.dispatchEvent(new Event('visibilitychange'));
  jest.advanceTimersByTime(10000);
  focused = true;
  window.dispatchEvent(new Event('focus'));
  jest.advanceTimersByTime(200);
  await render('next');
  jest.runAllTicks();
  jest.advanceTimersByTime(100);
  window.dispatchEvent(new Event('pagehide'));
  window.dispatchEvent(new Event('pagehide'));
  await act(async () => root.unmount());
  jest.runAllTicks();
  const props = send.mock.calls.map(([, fields]) => fields);
  expect(props.map(p => [p.duration_ms, p.reason])).toEqual([
    [1000, 'midnight'],
    [500, 'background'],
    [200, 'navigation'],
    [100, 'page_exit'],
  ]);
  expect(props.map(p => p.business_date)).toEqual([
    '2026-12-18',
    '2026-12-19',
    '2026-12-19',
    '2026-12-19',
  ]);
  expect(new Set(props.map(p => p.segment_id)).size).toBe(4);
  expect(captured).toHaveBeenCalledTimes(4);
  props.forEach((p, i) => {
    expect(p).toMatchObject({ ...common, occurred_at: p.ended_at });
    expect(captured.mock.calls[i][0]).toBe('active_duration');
    expect(captured.mock.calls[i][1]).toEqual({ ...p, event_name: '活跃时长' });
  });
  expect(JSON.stringify(captured.mock.calls)).not.toContain('secret');
});

test('shares IDs through real request interceptors and preserves each extra same-day edit as PostHog only', async () => {
  await http.post(base, { name: 'secret', resourceType: 'doc' }, { adapter });
  recordEditorInput('r');
  jest.advanceTimersByTime(30);
  startResourceDraft('r', 'edit');
  await http.patch(base + '/r', { content: 'secret' }, { adapter });
  startResourceDraft('r', 'edit');
  await http.patch(base + '/r', { name: 'secret' }, { adapter });
  expect(send).toHaveBeenCalledTimes(2);
  expect(captured.mock.calls.map(([name]) => name)).toEqual([
    'resource_add_started',
    'resource_add_success',
    'resource_edit_started',
    'resource_edit_success',
    'resource_edit_started',
    'resource_edit_success',
  ]);
  for (const [i, [name, props]] of send.mock.calls.entries()) {
    expect(name).toBe('core_action_start');
    const pair = {
      ...common,
      action_type: props.action_type,
      action_id: props.action_id,
      action_started_at: props.action_started_at,
    };
    expect(adapter.mock.calls[i][0].headers['x-omnibox-action-id']).toEqual(
      props.action_id
    );
    expect(captured.mock.calls[i * 2][1]).toMatchObject({
      ...pair,
      occurred_at: props.occurred_at,
    });
    expect(captured.mock.calls[i * 2 + 1][1]).toMatchObject({
      ...pair,
      result_source: 'client',
      status: 'success',
    });
  }
  expect(adapter.mock.calls[2][0].headers['x-omnibox-action-id']).toBe(
    send.mock.calls[1][1].action_id
  );
  expect(captured.mock.calls[4][1]?.action_id).not.toBe(
    send.mock.calls[1][1].action_id
  );
  expect(captured.mock.calls[5][1]?.pairing_excluded).toBe(true);
  expect(JSON.stringify(captured.mock.calls)).not.toContain('secret');
});

test('pairs a draft created before input and a cancelled result exactly once', () => {
  startResourceDraft('folder', 'edit');
  recordEditorInput('folder');
  discardResourceDraft('folder', 'edit');
  discardResourceDraft('folder', 'edit');
  expect(captured).toHaveBeenCalledTimes(2);
  expect(captured.mock.calls[1][1]).toMatchObject({
    action_id: send.mock.calls[0][1].action_id,
    status: 'cancelled',
    result_source: 'client',
  });
});

test('a file attempt retains one key through signing and creation or storage failure', async () => {
  await trackFileAddition(async behaviorAction => {
    const file = await http.post(
      base + '/files',
      {},
      { adapter, behaviorAction }
    );
    return http.post(
      base,
      { file_id: file.id, resourceType: 'file' },
      { adapter }
    );
  });
  expect(send).toHaveBeenCalledTimes(1);
  for (const [config] of adapter.mock.calls)
    expect(config.headers['x-omnibox-action-id']).toBe(
      captured.mock.calls[0][1]?.action_id
    );
  await expect(
    trackFileAddition(async behaviorAction => {
      await http.post(base + '/files', {}, { adapter, behaviorAction });
      throw new Error('secret');
    })
  ).rejects.toThrow();
  expect(captured.mock.calls[3][1]).toMatchObject({
    status: 'failed',
    action_id: send.mock.calls[1][1].action_id,
  });
  expect(JSON.stringify(captured.mock.calls)).not.toContain('secret');
});

test('freezes the original AI turn across retries and does not turn pending work into failure', () => {
  const requestId = beginHomeChat('copilot')!;
  const action = beginChat(requestId, 'chat', 'conversation');
  const stream = '/api/v1/namespaces/n/wizard/ask';
  const headers = behaviorRequestHeaders('POST', stream, {}, action);
  const retry = captureBehaviorCorrelation(
    '/namespaces/n/wizard/conversations/chat/messages',
    beginChat(requestId, 'chat', 'conversation')
  );
  expect(restoreBehaviorHeaders(retry)).toEqual(headers);
  expect(headers['x-omnibox-action-id']).toBe(
    captured.mock.calls[0][1]?.action_id
  );
  expect(send).toHaveBeenCalledTimes(1);
  expect(captured).toHaveBeenCalledTimes(1);
  finishChat(requestId, 'success');
  finishChat(requestId, 'cancelled');
  expect(captured.mock.calls.map(([name]) => name)).toEqual([
    'ai_conversation_started',
    'ai_conversation_success',
  ]);
  expect(captured.mock.calls[1][1]).toMatchObject({
    ...common,
    action_id: headers['x-omnibox-action-id'],
    action_started_at: headers['x-omnibox-action-started-at'],
    result_source: 'client',
  });
});

test('switches legacy and shadow sends independently, leaving existing PostHog actions enabled', () => {
  const flush = () => {
    const visit = behavior.visit({
      scope: 'global',
      target: 'app',
      exposure: false,
    });
    jest.advanceTimersByTime(30);
    visit.close();
  };
  for (const value of [0, -1, 1.2, 101, NaN]) {
    configureBehaviorMigration(value, 'v1', 'abc123');
    expect(inMigrationGroup()).toBe(false);
  }
  flush();
  expect(send).toHaveBeenCalledTimes(1);
  expect(captured).not.toHaveBeenCalled();
  beginBusinessAction('resource_add', {})('success');
  expect(captured.mock.calls[0][1]?.migration_group).toBe('control');
  configureBehaviorTracking(false, send);
  configureBehaviorMigration(100, 'v1', 'abc123');
  flush();
  expect(send).toHaveBeenCalledTimes(1);
  expect(captured.mock.calls[2][0]).toBe('active_duration');
  configureBehaviorTracking(true, send);
  jest.spyOn(console, 'error').mockImplementation(() => {});
  captured.mockImplementationOnce(() => {
    throw new Error('SDK disabled');
  });
  flush();
  expect(send).toHaveBeenCalledTimes(2);
  send.mockRejectedValueOnce(new Error('unreachable'));
  flush();
  expect(captured).toHaveBeenCalledTimes(5);
});

test('drops late results after a user switch and never attaches them to the next user', () => {
  const finish = beginBusinessAction('resource_edit', {});
  const id = beginHomeChat('conversation');
  localStorage.setItem('uid', 'different');
  finish('success');
  finishChat(id, 'failed');
  expect(captured).toHaveBeenCalledTimes(2);
});

test('stops only legacy migrated behavior while keeping comments and other legacy events', () => {
  configureBehaviorMigration(100, 'v1', 'abc123', false);
  expect(behaviorRequestHeaders('POST', base, { resourceType: 'doc' })).toEqual(
    {}
  );
  expect(
    behaviorRequestHeaders('POST', base + '/r/comment-threads', {
      type: 'document',
    })
  ).toHaveProperty('x-omnibox-action-id');
  const visit = behavior.visit({
    scope: 'resource',
    target: 'resource_detail',
  });
  jest.advanceTimersByTime(300);
  visit.close();
  expect(send.mock.calls.map(([name]) => name)).toEqual([
    'core_action_start',
    'ui_exposure',
  ]);
  expect(captured.mock.calls.map(([name]) => name)).toEqual([
    'active_duration',
  ]);
});

test.each([true, false])(
  'the native host owns timing whether it opts into the behavior bridge (%s) or not',
  optedIn => {
    const host = window as Window & {
      ReactNativeWebView?: { postMessage: jest.Mock };
      __omniboxNativeBehavior?: boolean;
    };
    host.ReactNativeWebView = { postMessage: jest.fn() };
    host.__omniboxNativeBehavior = optedIn;
    try {
      const visit = behavior.visit({
        scope: 'editor',
        target: 'resource_detail',
        exposure: false,
      });
      jest.advanceTimersByTime(250);
      visit.close();
      expect(host.ReactNativeWebView.postMessage).toHaveBeenCalledTimes(
        optedIn ? 1 : 0
      );
      expect(send).not.toHaveBeenCalled();
      expect(captured).not.toHaveBeenCalled();
    } finally {
      delete host.ReactNativeWebView;
      delete host.__omniboxNativeBehavior;
    }
  }
);

test('pairs retries when chat storage is full and drops free text in the error code', () => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('storage full');
  });
  const requestId = beginHomeChat('conversation')!;
  const action = beginChat(requestId, 'chat', 'conversation');
  expect(action?.action_id).toBe(captured.mock.calls[0][1]?.action_id);
  finishChat(requestId, 'failed', 'secret message');
  expect(captured.mock.calls.map(([name]) => name)).toEqual([
    'ai_conversation_started',
    'ai_conversation_failed',
  ]);
  expect(JSON.stringify(captured.mock.calls)).not.toContain('secret');
});

test('treats a completed folder batch with no folder ID as failed, without inferring other pending outcomes', () => {
  const result = {
    id: undefined,
    success_ids: [],
    failed_ids: ['doc'],
    name_conflict_ids: [],
  };
  resourceWrite('POST', base + '/batch-folder', {})!.success(result);
  resourceWrite('POST', '/namespaces/n/wizard/collect/url', {})!.success({});
  expect(captured.mock.calls.map(([name]) => name)).toEqual([
    'resource_add_started',
    'resource_add_failed',
    'resource_add_started',
  ]);
});

test('distinguishes legacy-only requests from missed starts when PostHog is unavailable', () => {
  const stream = '/api/v1/namespaces/n/wizard/ask';
  behaviorRequestHeaders('POST', stream, {
    query: '',
    tool_call: { decisions: [{ reason: 'secret' }] },
  });
  behaviorRequestHeaders('POST', base, { resourceType: 'rss_item' });
  behaviorRequestHeaders('POST', stream, { query: 'secret' });
  expect(send.mock.calls.map(([, props]) => props.pairing_excluded)).toEqual([
    true,
    true,
    undefined,
  ]);
  expect(JSON.stringify(send.mock.calls)).not.toContain('secret');
});

test('an edit spanning midnight keeps one PostHog attempt and labels the second daily legacy start', async () => {
  recordEditorInput('overnight');
  startResourceDraft('overnight', 'edit');
  jest.advanceTimersByTime(2000);
  recordEditorInput('overnight');
  await http.patch(base + '/overnight', { content: 'secret' }, { adapter });
  expect(send.mock.calls.map(([, p]) => p.pairing_excluded)).toEqual([
    undefined,
    true,
  ]);
  const [yesterday, today] = send.mock.calls.map(([, p]) => p.action_id);
  expect(today).not.toBe(yesterday);
  expect(adapter.mock.calls[0][0].headers['x-omnibox-action-id']).toBe(today);
  expect(captured.mock.calls.map(([, p]) => p?.action_id)).toEqual([
    yesterday,
    yesterday,
  ]);
});
