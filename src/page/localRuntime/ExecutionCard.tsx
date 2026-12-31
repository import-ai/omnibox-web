import { format } from 'date-fns';
import { ChevronDown, Paperclip } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import { Alert, AlertTitle } from '@/components/ui/Alert';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { useChatRouteParams } from '@/page/chat/ChatRouteParamsContext';
import { ChatResourceLink } from '@/page/chat/components/ChatResourceLink';

import ExecutionStatus from './ExecutionStatus';
import {
  ExecutionEvent,
  LocalExecution,
  mergeEvents,
  runtimeApi,
  terminal,
  useCurrentDeviceId,
} from './runtime';

const time = (value: string) => format(new Date(value), 'yyyy-MM-dd HH:mm:ss');

function Field({
  label,
  children,
  nowrap = false,
}: {
  label: string;
  children: ReactNode;
  nowrap?: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={cn(
          'text-sm text-foreground',
          nowrap ? 'whitespace-nowrap' : 'break-all'
        )}
      >
        {children}
      </span>
    </div>
  );
}

function parseArtifact(data: string) {
  try {
    const artifact = JSON.parse(data);
    return typeof artifact?.id === 'string' && artifact.id
      ? { id: artifact.id as string, name: String(artifact.name) }
      : null;
  } catch {
    return null;
  }
}

// Uploaded artifacts are resources, so they open like any chat resource link.
function Artifact({
  data,
  namespaceId,
}: {
  data: string;
  namespaceId: string;
}) {
  const { namespaceId: routeNamespaceId } = useChatRouteParams();
  const artifact = parseArtifact(data);
  if (!artifact) return null;
  const props = {
    className:
      'inline-flex h-6 max-w-full items-center gap-1 rounded-lg border border-border px-2 text-xs font-medium text-foreground hover:bg-muted',
    href: `/${namespaceId}/${artifact.id}`,
    children: (
      <>
        <Paperclip className="size-3 shrink-0 text-muted-foreground" />
        <span className="truncate">{artifact.name}</span>
      </>
    ),
  };
  // Copilot opens resources in the route's namespace only.
  if (routeNamespaceId !== namespaceId)
    return <a {...props} target="_blank" rel="noopener noreferrer" />;
  return <ChatResourceLink {...props} resourceId={artifact.id} />;
}

export default function ExecutionCard({
  execution: e,
  deviceName,
  refresh,
  bordered = true,
  approvalOnly = false,
  deciding = false,
  onDecision,
}: {
  execution: LocalExecution;
  deviceName: string;
  refresh: () => void;
  bordered?: boolean;
  approvalOnly?: boolean;
  deciding?: boolean;
  onDecision?: (decision: 'approve' | 'reject') => Promise<void>;
}) {
  const { t } = useTranslation();
  const currentDeviceId = useCurrentDeviceId();
  const [events, setEvents] = useState<ExecutionEvent[]>([]);
  const [open, setOpen] = useState(!approvalOnly && !terminal.has(e.status));
  const expiresAt =
    e.status === 'awaiting_approval'
      ? Date.parse(e.approval_expires_at ?? '')
      : undefined;
  const [elapsedDeadline, setElapsedDeadline] = useState<number>();
  useEffect(() => {
    if (expiresAt === undefined || !Number.isFinite(expiresAt)) return;
    const timer = setTimeout(
      () => setElapsedDeadline(expiresAt),
      Math.max(0, expiresAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [expiresAt]);
  // Check again on click in case a background window delayed the timer.
  const expired = () =>
    expiresAt !== undefined &&
    (!Number.isFinite(expiresAt) ||
      elapsedDeadline === expiresAt ||
      Date.now() >= expiresAt);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const busy = submitting || deciding;
  useEffect(() => {
    if (!open) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let sequence = 0;
    const load = async () => {
      try {
        let page: ExecutionEvent[];
        do {
          page = await runtimeApi.events(e.id, sequence);
          if (!active) return;
          const batch = page;
          setEvents(old => mergeEvents(old, batch));
          if (page.length) sequence = page[page.length - 1].sequence;
        } while (page.length === 100);
        setError('');
      } catch (err) {
        if (active) setError(String(err));
      } finally {
        if (active && !terminal.has(e.status)) timer = setTimeout(load, 1000);
      }
    };
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [e.id, e.status, open]);
  const action = async (operation: () => Promise<unknown>) => {
    if (busy || expired()) return;
    setError('');
    setSubmitting(true);
    try {
      await operation();
      refresh();
    } catch (err) {
      setError(String(err));
    } finally {
      setSubmitting(false);
    }
  };
  const decide = (decision: 'approve' | 'reject') =>
    action(() =>
      onDecision ? onDecision(decision) : runtimeApi.decide(e.id, decision)
    );
  if (approvalOnly && expired()) return null;
  const output = events
    .filter(v => v.kind !== 'artifact' && v.kind !== 'status')
    .map(v => v.data)
    .join('');
  const artifacts = events.filter(v => v.kind === 'artifact');
  const failure =
    e.status === 'offline'
      ? t('local_runtime.offline_reason')
      : ['failed', 'unknown', 'denied'].includes(e.status)
        ? events.filter(v => v.kind === 'status').at(-1)?.data
        : undefined;
  return (
    <article
      className={cn(
        'flex flex-col gap-3 text-sm',
        bordered && 'rounded-md border border-border p-4'
      )}
    >
      {approvalOnly && (
        <span className="text-sm font-semibold">
          {t('chat.messages.tool_calls.function_name.execute_local_command')}
        </span>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate font-semibold text-foreground">
          {deviceName}
          {e.device_id === currentDeviceId && (
            <span className="ml-2 rounded-lg border px-2 py-0.5 text-xs">
              {t('local_runtime.this_device')}
            </span>
          )}
        </span>
        <ExecutionStatus status={e.status} />
      </div>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-xs text-foreground">
        {e.command}
      </pre>
      <div className="flex flex-wrap gap-x-8 gap-y-2">
        {!approvalOnly && (
          <Field label={t('local_runtime.device_id')}>{e.device_id}</Field>
        )}
        <Field label={t('local_runtime.cwd')}>{e.cwd}</Field>
        <Field label={t('local_runtime.timeout')} nowrap>
          {t('local_runtime.timeout_value', { count: e.timeout_seconds })}
        </Field>
        {!approvalOnly && (
          <Field label={t('local_runtime.created_at')} nowrap>
            {time(e.created_at)}
          </Field>
        )}
        {e.exit_code !== null && (
          <Field label={t('local_runtime.exit_code')} nowrap>
            {e.exit_code}
          </Field>
        )}
      </div>
      {e.approvals?.length > 0 && (
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">
            {t('local_runtime.approvals')}
          </span>
          {e.approvals.map((approval, index) => (
            <span key={index} className="flex gap-3 text-sm text-foreground">
              <span>
                {t(
                  `local_runtime.decision.${approval.decision === 'approve' ? 'approve' : 'reject'}`
                )}
              </span>
              <span className="text-muted-foreground">{time(approval.at)}</span>
            </span>
          ))}
        </div>
      )}
      {artifacts.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            {t('local_runtime.artifacts')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {artifacts.map(v => (
              <Artifact
                key={v.sequence}
                data={v.data}
                namespaceId={e.namespace_id}
              />
            ))}
          </div>
        </div>
      )}
      {failure && (
        <Alert variant="destructive">
          <AlertTitle>{t(`local_runtime.status.${e.status}`)}</AlertTitle>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-xs">
            {failure}
          </pre>
        </Alert>
      )}
      {open && (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            {t('local_runtime.output')}
          </span>
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-all rounded-md border border-border px-3 py-2 font-mono text-xs text-foreground">
            {output || (
              <span className="font-sans text-muted-foreground">
                {t('local_runtime.no_output')}
              </span>
            )}
          </pre>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!approvalOnly && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            aria-expanded={open}
            onClick={event => {
              trackButtonClick('local_runtime_execution_toggle');
              const handleClick = () => setOpen(!open);
              if (typeof handleClick === 'function') {
                (handleClick as (value?: typeof event) => void)(event);
              }
            }}
          >
            {t(
              open ? 'local_runtime.hide_output' : 'local_runtime.show_output'
            )}
            <ChevronDown
              className={cn(
                'size-3.5 transition-transform',
                open && 'rotate-180'
              )}
            />
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {e.status === 'awaiting_approval' &&
            (expired() ? (
              <span className="text-xs text-muted-foreground">
                {t('local_runtime.expired')}
              </span>
            ) : (
              <>
                <Button
                  trackName="local_runtime_execution_cancel"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void decide('reject')}
                >
                  {t('local_runtime.reject')}
                </Button>
                <Button
                  trackName="local_runtime_execution_confirm"
                  size="sm"
                  disabled={busy}
                  onClick={() => void decide('approve')}
                >
                  {t('local_runtime.approve')}
                </Button>
              </>
            ))}
          {!terminal.has(e.status) && e.status !== 'awaiting_approval' && (
            <Button
              trackName="local_runtime_run_cancel"
              size="sm"
              variant="outline"
              disabled={busy || e.status === 'cancel_requested'}
              onClick={() => void action(() => runtimeApi.cancel(e.id))}
            >
              {t('local_runtime.cancel')}
            </Button>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </article>
  );
}
