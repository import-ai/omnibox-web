import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import {
  type ActionIdentity,
  behaviorUser,
  migrationFields,
} from './behaviorMigration';
import { elementViewedName } from './elementViewed';
import { currentProductPage, pageNames } from './pageViews';

type Props = Record<string, string | number | boolean | undefined>;

const businessEventNames = {
  active_duration: '活跃时长',
  resource_read_qualified: '资源有效阅读',
  resource_add_entry_clicked: '资源新增入口点击',
  resource_edit_started: '资源编辑发起',
  input_activation: 'AI 输入框激活',
  conversation_left: '离开 AI 会话',
  registration_completed: '注册成功',
  paywall_suppressed: '付费墙触发后未展示',
  $element_viewed: elementViewedName,
  paywall_upgrade_clicked: '付费墙升级入口点击',
  paywall_dismiss: '付费墙关闭',
  referral_task_interacted: '拉新任务操作',
  resource_add_started: '资源新增发起',
  resource_add_success: '资源新增成功',
  resource_add_failed: '资源新增失败',
  resource_add_cancelled: '资源新增取消',
  resource_edit_success: '资源编辑成功',
  resource_edit_failed: '资源编辑失败',
  resource_edit_cancelled: '资源编辑取消',
  ai_conversation_started: 'AI 对话发起',
  ai_conversation_success: 'AI 对话成功',
  ai_conversation_failed: 'AI 对话失败',
  ai_conversation_cancelled: 'AI 对话取消',
  comment_submit_success: '标注／文档评论提交成功',
  comment_submit_failed: '标注／文档评论提交失败',
  comment_submit_cancelled: '标注／文档评论提交取消',
  comment_started: '标注／文档评论发起',
};

export function captureBusiness(
  event: keyof typeof businessEventNames,
  props: Props,
  unload = false
) {
  if (!posthog.__loaded) return;
  try {
    if (props.contract_version === 1) {
      const identified = posthog.get_property?.('$user_id');
      if (identified && identified !== behaviorUser()) return;
      if (
        props.error_code !== undefined &&
        !/^[a-z0-9_.:-]{1,80}$/i.test(String(props.error_code))
      ) {
        props = { ...props, error_code: undefined };
      }
    }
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
  props: Props,
  action: ActionIdentity = {
    action_id: uuid(),
    action_started_at: new Date().toISOString(),
  }
) {
  const user = behaviorUser();
  const fields = {
    ...props,
    ...action,
    ...(kind !== 'comment' && {
      ...migrationFields(),
      action_type: kind,
      occurred_at: action.action_started_at,
    }),
  };
  captureBusiness(`${kind}_started`, fields);
  let finished = false;
  const finish = (
    status: 'success' | 'failed' | 'cancelled',
    result: Props = {}
  ) => {
    if (finished || user !== behaviorUser()) return;
    finished = true;
    captureBusiness(
      `${kind === 'comment' ? 'comment_submit' : kind}_${status}`,
      {
        ...fields,
        ...result,
        status,
        ...(kind !== 'comment' && {
          result_source: 'client',
          occurred_at: new Date().toISOString(),
        }),
      }
    );
  };
  return Object.assign(finish, {
    action:
      kind !== 'comment' && fields.migration_group === 'shadow'
        ? action
        : undefined,
  });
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
