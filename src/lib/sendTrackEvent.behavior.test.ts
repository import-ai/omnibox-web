/** @jest-environment jsdom */
import FingerprintJS from '@fingerprintjs/fingerprintjs';

import { http } from '@/lib/request';

import { configureBehaviorMigration } from './behaviorMigration';
import { track } from './sendTrackEvent';
jest.mock('@fingerprintjs/fingerprintjs', () => ({
  __esModule: true,
  default: { load: jest.fn() },
}));
jest.mock('@/lib/request', () => ({ http: { post: jest.fn() } }));
const settle = async () => {
  for (let i = 0; i < 60; i++) await Promise.resolve();
};
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});
it('keeps original ISO event time/IDs in offline behavior delivery and retries only trace', async () => {
  jest.useFakeTimers();
  localStorage.setItem('uid', 'user');
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: false,
  });
  jest.mocked(FingerprintJS.load).mockRejectedValue(new Error('blocked'));
  jest
    .mocked(http.post)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(undefined as never);
  const props = {
    schema_version: 1,
    event_id: 'a838671d-705b-4e08-b783-4daa4fab4d29',
    occurred_at: '2026-11-10T15:59:59.000Z',
    target: 'settings',
  };
  await track('ui_exposure', props);
  await settle();
  expect(http.post).not.toHaveBeenCalled();
  expect(
    JSON.parse(localStorage.getItem('omnibox_behavior_outbox')!)[0].props
      .occurred_at
  ).toBe(props.occurred_at);
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: true,
  });
  window.dispatchEvent(new Event('online'));
  await settle();
  jest.advanceTimersByTime(10_000);
  await settle();
  expect(http.post).toHaveBeenCalledTimes(2);
  expect(jest.mocked(http.post).mock.calls[0][0]).toBe('/trace');
  expect(jest.mocked(http.post).mock.calls[1][1]).toEqual(
    jest.mocked(http.post).mock.calls[0][1]
  );
  expect(jest.mocked(http.post).mock.calls[1][1]).toMatchObject({
    events: [{ name: 'ui_exposure', props }],
  });
});

it('retries migrated payloads without regenerating IDs or adding fingerprints', async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  localStorage.setItem('uid', 'migrated');
  jest
    .mocked(http.post)
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue(undefined as never);
  const props = {
    contract_version: 1,
    occurred_at: '2026-12-18T16:01:00.000Z',
    event_id: 'id',
    segment_id: 'segment',
    duration_ms: 2000,
  };
  await track('active_duration', {
    ...props,
    failure_reason: 'secret',
    finger: 'secret',
  });
  await settle();
  jest.advanceTimersByTime(10_000);
  await settle();
  expect(http.post).toHaveBeenCalledTimes(2);
  for (const [, body] of jest.mocked(http.post).mock.calls)
    expect(body).toEqual({
      events: [
        { name: 'active_duration', props: { ...props, platform: 'web' } },
      ],
    });
  expect(FingerprintJS.load).not.toHaveBeenCalled();
});

it('drops disabled legacy rows at dispatch without crossing accounts or blocking unrelated rows', async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.mocked(http.post).mockResolvedValue(undefined as never);
  localStorage.setItem('uid', 'original');
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: false,
  });
  await track('active_duration', { event_id: 'before-upgrade' });
  await track('core_action_start', {
    contract_version: 1,
    action_type: 'ai_conversation',
  });
  await track('core_action_result', { action_type: 'resource_edit' });
  await track('core_action_start', { action_type: 'resource_add' });
  await track('core_action_start', { action_type: 'document_comment' });
  await settle();

  configureBehaviorMigration(100, 'v1', 'build', false);
  localStorage.setItem('uid', 'other');
  Object.defineProperty(navigator, 'onLine', {
    configurable: true,
    value: true,
  });
  await track('ui_exposure', { target: 'settings' });
  await settle();
  expect(http.post).toHaveBeenCalledTimes(1);
  expect(jest.mocked(http.post).mock.calls[0][1]).toMatchObject({
    events: [{ name: 'ui_exposure' }],
  });
  localStorage.setItem('uid', 'original');
  window.dispatchEvent(new Event('omnibox:credential-changed'));
  await settle();
  expect(http.post).toHaveBeenCalledTimes(2);
  expect(jest.mocked(http.post).mock.calls[1][1]).toMatchObject({
    events: [
      { name: 'core_action_start', props: { action_type: 'document_comment' } },
    ],
  });
  expect(localStorage.getItem('omnibox_behavior_outbox')).toBe('[]');
  configureBehaviorMigration(100, 'v1', 'build');
  window.dispatchEvent(new Event('online'));
  await settle();
  expect(http.post).toHaveBeenCalledTimes(2);
});

it('rechecks account and delivery policy immediately before the adapter sends a migrated row', async () => {
  jest.clearAllMocks();
  localStorage.setItem('uid', 'original');
  jest.mocked(http.post).mockResolvedValue(undefined as never);
  await track('active_duration', { event_id: 'pending' });
  await settle();
  const valid = jest.mocked(http.post).mock.calls[0][2]?.traceScopeValid;
  expect(valid?.()).toBe(true);
  localStorage.setItem('uid', 'other');
  expect(valid?.()).toBe(false);
  localStorage.setItem('uid', 'original');
  configureBehaviorMigration(100, 'v1', 'build', false);
  expect(valid?.()).toBe(false);
  configureBehaviorMigration(100, 'v1', 'build');
});
