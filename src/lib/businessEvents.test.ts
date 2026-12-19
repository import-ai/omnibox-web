/** @jest-environment jsdom */

import posthog from 'posthog-js';

import {
  endPaywall,
  exposePaywall,
  paywallExposure,
} from '@/components/paywall/paywallAnalytics';
import type { PaywallRequest } from '@/components/paywall/paywallTypes';
import type { ConversationDetail } from '@/page/chat/core/types/conversation';
import { referralInteraction } from '@/page/inviteReferral/businessEvents';

import { captureRegistration, failAction } from './businessEvents';
import {
  beginChat,
  beginHomeChat,
  bindChatMessage,
  finishChat,
  reconcileChatHistory,
} from './chatBusinessEvents';
import {
  discardResourceDraft,
  resourceWrite,
  startResourceDraft,
  trackFileAddition,
} from './resourceBusinessEvents';

jest.mock('posthog-js', () => ({
  __loaded: true,
  capture: jest.fn(() => ({})),
}));
jest.mock('./pageViews', () => ({
  currentProductPage: () => 'chat_home_page',
  pageNames: { chat_home_page: '对话首页' },
}));
const events = (): Record<string, unknown>[] =>
  jest
    .mocked(posthog.capture)
    .mock.calls.map(([event, props]) => ({ event, ...props }));
beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});
test('reports a confirmed registration once with the account identity and method', () => {
  captureRegistration({ id: 'existing' }, 'wechat');
  captureRegistration({ id: 'new', is_new_user: true }, 'email');
  captureRegistration({ id: 'new', is_new_user: true }, 'email');
  expect(events()).toEqual([
    expect.objectContaining({
      event: 'registration_completed',
      event_name: '注册成功',
      distinct_id: 'new',
      signup_method: 'email',
    }),
  ]);
});
test('one upload attempt per file includes storage failures and excludes automatic additions', async () => {
  expect(
    resourceWrite('POST', '/namespaces/n/resources', {
      resourceType: 'rss_item',
    })
  ).toBeUndefined();
  expect(
    resourceWrite('POST', '/namespaces/n/resources', {
      resourceType: 'file',
      file_id: 'f',
    })
  ).toBeUndefined();
  await trackFileAddition(async () => ({ id: 'a' }));
  await expect(
    trackFileAddition(async () => {
      throw Object.assign(new Error(), { code: 'STORAGE_LIMIT' });
    })
  ).rejects.toThrow();
  expect(events().map(e => e.event)).toEqual([
    'resource_add_started',
    'resource_add_success',
    'resource_add_started',
    'resource_add_failed',
  ]);
  const [start, success, retry, failed] = events();
  expect(success).toMatchObject({
    action_id: start.action_id,
    resource_id: 'a',
    status: 'success',
  });
  expect(failed).toMatchObject({
    action_id: retry.action_id,
    error_code: 'STORAGE_LIMIT',
    status: 'failed',
  });
  expect(retry.action_id).not.toBe(start.action_id);
});
test('pairs one draft with each save or explicit cancellation and preserves comment IDs', () => {
  startResourceDraft('doc', 'edit');
  startResourceDraft('doc', 'edit');
  const save = resourceWrite('PATCH', '/namespaces/n/resources/doc', {
    name: 'private title',
  })!;
  failAction(save.finish, { code: 'CONFLICT' });
  save.success({ id: 'doc' });
  startResourceDraft('doc', 'edit');
  discardResourceDraft('doc', 'edit');
  startResourceDraft('doc', 'annotation', 'thread');
  const reply = resourceWrite(
    'POST',
    '/namespaces/n/resources/doc/comment-threads/thread/comments',
    { content: 'private text' }
  )!;
  reply.success({ id: 'thread', comments: [{ id: 'first' }, { id: 'new' }] });
  reply.success({ id: 'thread', comments: [{ id: 'new' }] });
  const all = events();
  expect(all).toHaveLength(6);
  expect(all[1]).toMatchObject({
    event: 'resource_edit_failed',
    event_name: '资源编辑失败',
    action_id: all[0].action_id,
    status: 'failed',
  });
  expect(all[3]).toMatchObject({
    event: 'resource_edit_cancelled',
    event_name: '资源编辑取消',
    action_id: all[2].action_id,
    status: 'cancelled',
  });
  expect(all[5]).toMatchObject({
    event: 'comment_submit_success',
    event_name: '标注／文档评论提交成功',
    action_id: all[4].action_id,
    comment_id: 'new',
    thread_id: 'thread',
    status: 'success',
  });
  expect(JSON.stringify(all)).not.toContain('private');
});
test('keeps one pending turn while a manual retry replaces the triggering event', () => {
  beginChat('turn', 'conv', 'conversation', 'send');
  beginChat('turn', 'conv', 'conversation', 'manual-retry');
  finishChat('turn', 'success');
  expect(events()).toHaveLength(2);
  const [start, result] = events();
  expect(start.click_event_id).toBe('send');
  expect(result).toMatchObject({
    event: 'ai_conversation_success',
    click_event_id: 'manual-retry',
    action_id: start.action_id,
  });
});
test('clears the original click if capturing the retry failed', () => {
  beginChat('turn', 'conv', 'conversation', 'send');
  beginChat('turn', 'conv', 'conversation', undefined);
  finishChat('turn', 'success');
  expect(events()[1].click_event_id).toBeUndefined();
});
test('correlates a queued first turn with its own terminal server reply', () => {
  const id = beginHomeChat('copilot')!;
  beginChat(id, 'conv', 'conversation');
  bindChatMessage(id, 'question', 'user');
  const snapshot = (parent_id: string, status: string) =>
    ({
      current_node: 'answer',
      mapping: {
        question: { id: 'question', message: { role: 'user' } },
        other: { id: 'other', message: { role: 'user' } },
        answer: {
          id: 'answer',
          parent_id,
          message: { role: 'assistant' },
          status,
        },
      },
    }) as unknown as ConversationDetail;
  reconcileChatHistory('conv', snapshot('other', 'success'));
  reconcileChatHistory('conv', snapshot('question', 'streaming'));
  expect(events()).toHaveLength(1);
  reconcileChatHistory('conv', snapshot('question', 'success'));
  finishChat(id, 'cancelled');
  const [start, result] = events();
  expect(result).toMatchObject({
    event: 'ai_conversation_success',
    event_name: 'AI 对话成功',
    action_id: start.action_id,
    action_started_at: start.action_started_at,
    status: 'success',
    surface: 'copilot',
    message_id: 'answer',
  });
  expect(events()).toHaveLength(2);
});
test('distinguishes an unshown paywall from a real presentation and dismissal', () => {
  const req: PaywallRequest = {
    id: 1,
    scene: 'credits_limit',
    trigger: 'send',
  };
  endPaywall({ ...req }, 'replaced');
  exposePaywall(req, 'owner', 'basic');
  exposePaywall(req, 'owner', 'basic');
  const exposure_id = paywallExposure(req);
  endPaywall(req, 'navigate');
  const [suppressed, shown, closed] = events();
  expect(suppressed).toMatchObject({
    event: 'paywall_suppressed',
    event_name: '付费墙触发后未展示',
    attempt_id: expect.any(String),
  });
  expect(shown).toMatchObject({
    event: '$element_viewed',
    event_name: '元素曝光',
    element_id: 'paywall',
    element_name: '付费墙',
    element_type: 'dialog',
    scene: 'credits_limit',
    trigger: 'send',
    exposure_id,
  });
  expect(closed).toMatchObject({
    event: 'paywall_dismiss',
    event_name: '付费墙关闭',
    exposure_id,
    reason: 'navigate',
  });
  expect(events()).toHaveLength(3);
});
test('records the invitation task and copy target without the copied content', () => {
  window.history.replaceState({}, '', '/?entry=activation');
  referralInteraction('invite_referral_page_task_button', 'task', {
    task_module: 'gift',
    task_code: 'phone_bound',
  });
  referralInteraction('referral_share_dialog_copy_code_button', 'copy', {
    copy_target: 'code',
  });
  expect(events()).toEqual([
    expect.objectContaining({
      event: 'referral_task_interacted',
      entry: 'activation',
      task_module: 'gift',
      task_code: 'phone_bound',
    }),
    expect.objectContaining({
      event: 'referral_task_interacted',
      action: 'copy',
      copy_target: 'code',
    }),
  ]);
});
