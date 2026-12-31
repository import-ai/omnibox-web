import { Check, Gift, Link, UserPlus } from 'lucide-react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/Button';
import { cn } from '@/lib/utils';
import {
  createGuideRequest,
  type GuideRequest,
} from '@/page/sidebar/uploadGuide';
import type { InviteOverview, InviteTask } from '@/service/inviteReferral';

import { referralInteraction } from './businessEvents';
import { CreditsHelp } from './CreditsHelp';
import { InviteNote } from './InviteNote';
import { InviteRuleArrow } from './InviteRuleArrow';
import { taskState } from './taskState';
import {
  trackInviteReferralInviteNowClick,
  trackInviteReferralTaskClick,
} from './tracking';

const RULE_STEPS = [
  { key: 'copy', Icon: Link },
  { key: 'bind', Icon: UserPlus },
  { key: 'task', Icon: Gift },
] as const;

interface InviteActivityPanelProps {
  overview: InviteOverview;
  onInvite: () => void;
  onTask: (task: InviteTask, request?: GuideRequest) => void;
  wechatBinding?: boolean;
}

function NewcomerTasks({
  overview,
  onTask,
  wechatBinding = false,
}: {
  overview: InviteOverview;
  onTask: (task: InviteTask, request?: GuideRequest) => void;
  wechatBinding?: boolean;
}) {
  const { t } = useTranslation();
  const tasks = overview.newcomer_tasks;
  if (!tasks) return null;
  const activation = tasks.audience === 'activation';
  const taskModule = activation ? 'gift' : 'tasks';
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-background">
      <div className="flex items-center justify-between px-4 pt-[23px]">
        <h2 className="text-sm font-medium">
          {t(
            activation
              ? 'inviteReferral.tasks.giftTitle'
              : 'inviteReferral.tasks.title'
          )}
        </h2>
        <span className="text-xs text-muted-foreground">
          {t('inviteReferral.tasks.expires', { count: tasks.remaining_days })}
        </span>
      </div>
      <div className="mt-2">
        {tasks.items.map((task, index) => {
          const status = taskState(tasks, task);
          const completed = status === 'completed';
          const locked = status === 'locked';
          const granting = status === 'granting';
          const wechatBusy =
            wechatBinding &&
            (task.action === 'wechat_assistant_binding' ||
              task.action === 'wechat_oa_binding');
          return (
            <div key={task.task_code}>
              {index > 0 ? <div className="mx-4 h-px bg-border" /> : null}
              <div className="flex min-h-16 items-center px-4 py-3">
                <div className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-blue-100">
                  {completed ? (
                    <Check
                      className="size-3.5 text-blue-500"
                      strokeWidth={2.5}
                    />
                  ) : (
                    <span className="text-[11px] font-medium text-blue-500">
                      {index + 1}
                    </span>
                  )}
                </div>
                <div className="ml-3 min-w-0 flex-1">
                  <p className="text-sm font-medium leading-5">{task.title}</p>
                  <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <span>{task.reward_text}</span>
                    <CreditsHelp
                      taskCode={task.task_code}
                      credits={task.reward_credits}
                      split={tasks.campaign_version === 2}
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={
                    completed || granting || locked ? 'outline' : 'default'
                  }
                  className={cn(
                    'px-3 text-xs shadow-none disabled:pointer-events-auto disabled:cursor-default',
                    tasks.campaign_version === 2
                      ? 'h-8 min-w-16'
                      : 'h-[25px] min-w-[67px]',
                    completed &&
                      'border-border bg-background text-muted-foreground hover:bg-accent disabled:bg-background',
                    locked &&
                      'border-border bg-background text-muted-foreground hover:bg-background hover:text-muted-foreground'
                  )}
                  key={status}
                  data-business-target="referral_task"
                  data-task-status={status}
                  data-task-module={taskModule}
                  data-code-type={tasks.code_type}
                  data-campaign-version={tasks.campaign_version}
                  data-product-button="task"
                  data-product-value={task.task_code}
                  disabled={
                    completed ||
                    granting ||
                    (locked && !!tasks.campaign_version) ||
                    wechatBusy ||
                    (!locked && !task.action)
                  }
                  onClick={event => {
                    const request =
                      status === 'pending' &&
                      task.task_code === 'file_uploaded' &&
                      task.action === 'upload_file'
                        ? createGuideRequest(taskModule)
                        : undefined;
                    referralInteraction(
                      'invite_referral_page_task_button',
                      'task',
                      {
                        task_module: taskModule,
                        guide_id: request?.id,
                        task_code: task.task_code,
                        task_status: status,
                        code_type: tasks.code_type,
                        campaign_version: tasks.campaign_version,
                        exposure_id: event.currentTarget.dataset.exposureId,
                      }
                    );
                    trackInviteReferralTaskClick(
                      tasks.audience,
                      task.task_code
                    );
                    if (locked) {
                      toast.warning(t('inviteReferral.tasks.phoneRequired'), {
                        position: 'bottom-right',
                      });
                      return;
                    }
                    onTask(task, request);
                  }}
                >
                  {t(
                    completed
                      ? 'inviteReferral.tasks.completed'
                      : granting
                        ? 'inviteReferral.tasks.granting'
                        : 'inviteReferral.tasks.action'
                  )}
                </Button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function InviteActivityPanel({
  overview,
  onInvite,
  onTask,
  wechatBinding = false,
}: InviteActivityPanelProps) {
  const { t } = useTranslation();
  const rewardRules = overview.reward_rules ?? [];
  const notes = overview.notes ?? [];

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-64 pt-6">
        <div className="flex flex-col gap-1">
          {overview.newcomer_tasks ? (
            <NewcomerTasks
              overview={overview}
              onTask={onTask}
              wechatBinding={wechatBinding}
            />
          ) : null}
          <div className="rounded-lg px-3 py-4">
            <h2 className="text-sm font-medium">
              {t('inviteReferral.rules.inviteTitle')}
            </h2>
            <div className="mt-3.5 flex w-full items-start">
              {RULE_STEPS.map(({ key, Icon }, index) => (
                <Fragment key={key}>
                  <div className="flex min-w-0 flex-1 flex-col items-center">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-blue-100">
                      <Icon className="size-[18px] text-blue-500" />
                    </div>
                    <p
                      className={cn(
                        'mt-2 w-full min-w-0 text-center text-xs leading-4',
                        index < RULE_STEPS.length - 1 &&
                          'overflow-visible whitespace-nowrap'
                      )}
                    >
                      {t(`inviteReferral.rules.steps.${key}`)}
                    </p>
                  </div>
                  {index < RULE_STEPS.length - 1 ? <InviteRuleArrow /> : null}
                </Fragment>
              ))}
            </div>
            {rewardRules.length > 0 ? (
              <div className="mt-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-medium">
                    {t('inviteReferral.rewards.title')}
                  </h2>
                </div>
                <div className="mt-4 overflow-hidden rounded-lg border border-border">
                  <div className="grid grid-cols-2">
                    <div className="border-r border-border px-3 py-3 text-center text-sm font-medium dark:border-border">
                      {t('inviteReferral.rewards.task')}
                    </div>
                    <div className="px-3 py-3 text-center text-sm font-medium">
                      {t('inviteReferral.rewards.both')}
                    </div>
                  </div>
                  {rewardRules.map(rule => (
                    <div
                      key={rule.task_code}
                      className="grid grid-cols-2 border-t border-border"
                    >
                      <div className="flex items-center justify-center border-r border-border px-3 py-3 text-center text-xs dark:border-border">
                        {rule.task_text}
                      </div>
                      <div className="flex items-center justify-center gap-1 px-3 py-3 text-center text-xs font-normal text-blue-500">
                        <span>{rule.reward_text}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          {notes.length > 0 ? (
            <div className="px-3">
              <h2 className="text-sm font-medium">
                {t('inviteReferral.rules.notesTitle')}
              </h2>
              <div className="mt-2 flex flex-col gap-1">
                {notes.map((note, index) => (
                  <InviteNote key={index} note={note} />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute right-3 bottom-0 left-0 z-10 h-[200px] bg-[linear-gradient(180deg,color-mix(in_oklab,var(--background)_20%,transparent)_0%,color-mix(in_oklab,var(--background)_75%,transparent)_12%,var(--background)_28%)]"
      />
      <div className="absolute inset-x-0 bottom-0 z-20 px-6 pb-5 pt-3">
        <div className="px-5">
          <h2 className="text-base font-medium">
            {t('inviteReferral.share.exclusiveLink')}
          </h2>
          <p className="mt-1 text-sm leading-[26px]">
            {t('inviteReferral.share.exclusiveLinkHint')}
          </p>
        </div>
        <div className="px-2">
          <Button
            type="button"
            data-product-button="invite"
            className="mt-3 h-12 w-full text-base shadow-none"
            onClick={() => {
              referralInteraction(
                'invite_referral_page_invite_button',
                'invite'
              );
              trackInviteReferralInviteNowClick();
              onInvite();
            }}
          >
            {t('inviteReferral.inviteNow')}
          </Button>
        </div>
      </div>
    </div>
  );
}
