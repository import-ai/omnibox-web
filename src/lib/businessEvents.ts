import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import { currentProductPage, pageNames } from './pageViews';

type Props = Record<string, string | number | boolean | undefined>;

const businessEventNames = {
  resource_read_qualified: '资源有效阅读',
  active_duration: '前台有效停留时长片段',
  ui_exposure: '业务入口或区域实际曝光',
  resource_add_entry_clicked: '资源新增入口点击',
  resource_edit_started: '资源编辑发起',
  input_activation: 'AI 输入框激活',
  conversation_left: '离开 AI 会话',
  registration_completed: '注册成功',
  paywall_suppressed: '付费墙触发后未展示',
  paywall_exposed: '付费墙实际曝光',
  paywall_upgrade_clicked: '付费墙升级入口点击',
  paywall_dismiss: '付费墙关闭',
  referral_entry_exposed: '拉新入口实际曝光',
  referral_task_interacted: '拉新任务操作',
  assistant_surface_exposed: '助手管理界面曝光',
  resource_add_started: '资源新增发起',
  resource_add_result: '资源新增结果',
  resource_edit_result: '资源编辑结果',
  ai_conversation_started: 'AI 对话发起',
  ai_conversation_result: 'AI 对话结果',
  comment_submit_result: '标注／文档评论提交结果',
  comment_started: '标注／文档评论发起',
};

export function captureBusiness(
  event: keyof typeof businessEventNames,
  props: Props,
  unload = false
) {
  if (!posthog.__loaded) return;
  try {
    const page = currentProductPage();
    return posthog.capture(
      event,
      {
        origin_platform: 'web',
        ...(page && { page_id: page, page_name: pageNames[page] }),
        ...props,
        event_name: businessEventNames[event],
      },
      unload ? { transport: 'sendBeacon', send_instantly: true } : undefined
    );
  } catch (error) {
    console.error('Unable to capture PostHog business event', event, error);
  }
}

export function beginBusinessAction(
  kind: 'resource_add' | 'resource_edit' | 'comment',
  props: Props
) {
  const fields = {
    ...props,
    action_id: uuid(),
    action_started_at: new Date().toISOString(),
  };
  captureBusiness(`${kind}_started`, fields);
  let finished = false;
  return (status: 'success' | 'failed' | 'cancelled', result: Props = {}) => {
    if (finished) return;
    finished = true;
    captureBusiness(
      kind === 'comment' ? 'comment_submit_result' : `${kind}_result`,
      {
        ...fields,
        status,
        ...result,
      }
    );
  };
}

export type FinishAction = ReturnType<typeof beginBusinessAction>;

export function failAction(finish: FinishAction, error: unknown) {
  const err = error as
    | { name?: string; code?: string; response?: { data?: { code?: string } } }
    | undefined;
  finish(
    err?.name === 'AbortError' || err?.code === 'ERR_CANCELED'
      ? 'cancelled'
      : 'failed',
    {
      error_code: err?.response?.data?.code ?? err?.code,
    }
  );
}

export function captureRegistration(
  session: { id: string; is_new_user?: boolean },
  method: string
) {
  if (!posthog.__loaded || !session.is_new_user || !session.id) return;
  const key = 'posthog:registration_completed:' + session.id;
  if (localStorage.getItem(key)) return;
  const captured = captureBusiness(
    'registration_completed',
    {
      distinct_id: session.id,
      signup_method: method,
    },
    true
  );
  if (captured) localStorage.setItem(key, '1');
}
