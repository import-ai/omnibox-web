import { format } from 'date-fns';
import { Ban, Bot, Check, Clock3 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';

import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/Spinner';
import useConfig from '@/hooks/useConfig';
import useNamespaceList from '@/hooks/useNamespaceList';
import { http } from '@/lib/request';
import { API_KEY_PERMISSION_MATRIX } from '@/page/settings/tabs/account/APIKeyForm';
import {
  APIKeyScopeSelect,
  type APIKeyScopeSelection,
} from '@/page/settings/tabs/account/APIKeyScopeSelect';
import WrapperPage from '@/page/user/WrapperPage';
import { fetchRootResources } from '@/service/resource';

export default function AgentAuthorizePage() {
  const [params] = useSearchParams();
  if (!localStorage.getItem('uid'))
    return (
      <Navigate
        replace
        to={
          '/user/login?' +
          new URLSearchParams({
            redirect: '/agent/authorize?' + params.toString(),
          })
        }
      />
    );
  const code = params.get('auth_code') || '';
  return (
    <WrapperPage useCard={false}>
      <Authorization key={code} code={code} />
    </WrapperPage>
  );
}
function Authorization({ code }: { code: string }) {
  const { t } = useTranslation();
  const tr = (key: string) => t('agentSetup.' + key);
  const navigate = useNavigate();
  const { config, loading } = useConfig();
  const { data } = useNamespaceList(
    config.commercial ? 'pro-namespaces' : 'namespaces',
    loading
  );
  const [chosen, choose] = useState('');
  const ns = chosen || data[0]?.id || '';
  const available = data.some(n => n.id === ns);
  useEffect(() => {
    if (!chosen && ns) choose(ns);
  }, [chosen, ns]);
  const [status, setStatus] = useState('loading');
  const [confirm, setConfirm] = useState('');
  const [scope, setScope] = useState<APIKeyScopeSelection>({
    root_resource_id: '',
  });
  const [personal, setPersonal] = useState('');
  const [note, setNote] = useState(
    () => tr('local') + ' · ' + format(new Date(), 'yyyy-MM-dd')
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [disabled, setDisabled] = useState<string[]>(['resources:delete']);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    if (!/^[a-f0-9]{64}$/.test(code)) {
      setStatus('expired');
      return;
    }
    http
      .post('/agent-session/info', { auth_code: code })
      .then(response => {
        if (!active) return;
        setConfirm(response.confirm_code);
        setStatus(
          ['pending', 'denied', 'expired'].includes(response.status)
            ? response.status
            : 'processed'
        );
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [code, retry]);
  useEffect(() => {
    if (!ns || personal || status !== 'pending') return;
    const controller = new AbortController();
    fetchRootResources(ns, { signal: controller.signal })
      .then(roots => {
        if (controller.signal.aborted) return;
        const id = roots.private?.id;
        if (!id) {
          setError(true);
          return;
        }
        setPersonal(id);
        setScope({ root_resource_id: id, resource_scope: 'resource' });
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [ns, status, retry, personal]);
  const permissions = API_KEY_PERMISSION_MATRIX.map(({ target, actions }) => ({
    target,
    permissions: actions.filter(
      action => !disabled.includes(target + ':' + action)
    ),
  })).filter(row => row.permissions.length);
  async function decide(approve: boolean) {
    if (busy || (approve && !available)) return;
    setBusy(true);
    setError(false);
    try {
      const res = await http.post('/agent-session/decide', {
        auth_code: code,
        approve,
        namespace_id: ns,
        attrs: { ...scope, note: note.trim(), permissions },
      });
      setStatus(
        res.status === 'approved' && approve
          ? 'approved'
          : ['expired', 'denied'].includes(res.status)
            ? res.status
            : 'processed'
      );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  const failure = (
    <button
      type="button"
      className="text-destructive"
      onClick={() => {
        setError(false);
        setRetry(n => n + 1);
      }}
    >
      {tr('failed')}
    </button>
  );
  if (status === 'loading') return error ? failure : <Spinner />;
  const ok = status === 'approved';
  const Icon = ok
    ? Check
    : status === 'pending'
      ? Bot
      : status === 'expired'
        ? Clock3
        : Ban;
  const header = (
    <h1 className="flex items-center justify-center gap-2 text-2xl font-medium">
      <Icon size={24} />
      {tr(status === 'pending' ? 'title' : status)}
    </h1>
  );
  if (status !== 'pending')
    return (
      <div className="flex flex-col gap-4 text-center text-sm">
        {header}
        <p className="text-muted-foreground">{tr(ok ? 'next' : 'restart')}</p>
        {ok && (
          <>
            <div className="rounded-lg border bg-background p-4">
              {data.find(n => n.id === ns)?.name} ·{' '}
              {tr(
                scope.resource_scope === 'personal_and_team'
                  ? 'team'
                  : scope.root_resource_id === personal
                    ? 'personal'
                    : 'selected'
              )}
            </div>
            <Button
              trackName="agent_manage_keys"
              onClick={() =>
                navigate('/' + ns, {
                  replace: true,
                  state: { agentKeys: true },
                })
              }
            >
              {tr('manage')}
            </Button>
          </>
        )}
      </div>
    );
  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4 text-sm">
      {header}
      <p className="text-center text-muted-foreground">{tr('verify')}</p>
      <div className="rounded-lg border bg-background p-3 text-center text-2xl font-semibold tracking-widest">
        {confirm}
      </div>
      <label>
        {tr('namespace')}
        <select
          className="mt-1 h-9 w-full rounded-md border bg-background px-2"
          value={ns}
          onChange={e => {
            setError(false);
            setScope({ root_resource_id: '' });
            setPersonal('');
            choose(e.target.value);
          }}
        >
          {!available && (
            <option value={ns} disabled>
              {tr('unavailable')}
            </option>
          )}
          {data.map(n => (
            <option key={n.id} value={n.id}>
              {n.name}
            </option>
          ))}
        </select>
      </label>
      <div className="space-y-1">
        {t('api_key.permission_scope')}
        {personal && (
          <APIKeyScopeSelect
            key={ns}
            namespaceId={ns}
            value={scope}
            onChange={setScope}
            loading={busy}
          />
        )}
      </div>
      <details>
        <summary className="cursor-pointer">
          {t('api_key.permissions')} ·{' '}
          {tr(
            disabled.length === 1 && disabled[0] === 'resources:delete'
              ? 'recommended'
              : 'custom'
          )}
        </summary>
        <div className="mt-2 space-y-3 rounded-md border bg-background p-3">
          {API_KEY_PERMISSION_MATRIX.map(({ target, actions }) => (
            <div key={target}>
              <div>{t('api_key.permission_sections.' + target)}</div>
              <div className="mt-1 flex flex-wrap gap-3">
                {actions.map(action => {
                  const key = target + ':' + action;
                  return (
                    <label className="flex items-center gap-1" key={key}>
                      <Checkbox
                        checked={!disabled.includes(key)}
                        onCheckedChange={v =>
                          setDisabled(prev =>
                            v ? prev.filter(k => k !== key) : [...prev, key]
                          )
                        }
                      />
                      {t('api_key.permission_types.' + action)}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
          <p className="text-xs text-destructive">{tr('warning')}</p>
        </div>
      </details>
      <label>
        {t('api_key.note')}
        <Input
          className="mt-1 bg-background"
          maxLength={128}
          value={note}
          onChange={e => setNote(e.target.value)}
        />
      </label>
      {error && failure}
      <Button
        trackName="agent_authorize"
        disabled={
          busy ||
          !available ||
          !confirm ||
          !scope.root_resource_id ||
          !permissions.length
        }
        onClick={() => decide(true)}
      >
        {tr('approve')}
      </Button>
      <Button
        trackName="agent_cancel"
        variant="outline"
        disabled={busy}
        onClick={() => decide(false)}
      >
        {t('cancel')}
      </Button>
    </fieldset>
  );
}
