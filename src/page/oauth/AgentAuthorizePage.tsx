import { format } from 'date-fns';
import { Ban, Bot, Check, ChevronDown, Clock3 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';

import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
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

const HEX_64 = /^[a-f0-9]{64}$/;

type SessionStatus =
  'loading' | 'pending' | 'approved' | 'denied' | 'expired' | 'processed';

export default function AgentAuthorizePage() {
  const [params] = useSearchParams();
  if (!localStorage.getItem('uid')) {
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
  }
  const code = params.get('auth_code') || '';
  return (
    <WrapperPage
      contentAlign="golden"
      useCard={false}
      contentClassName="max-w-[352px]"
      mobileLanguageOnly
    >
      <Authorization key={code} code={code} />
    </WrapperPage>
  );
}

function Authorization({ code }: { code: string }) {
  const { t } = useTranslation();
  const tr = (key: string) => t('agentSetup.' + key);
  const navigate = useNavigate();
  const { config, loading: configLoading } = useConfig();
  const { data: namespaces } = useNamespaceList(
    config.commercial ? 'pro-namespaces' : 'namespaces',
    configLoading
  );

  const [selectedNs, setSelectedNs] = useState('');
  const ns = selectedNs || namespaces[0]?.id || '';
  const available = namespaces.some(n => n.id === ns);

  const [status, setStatus] = useState<SessionStatus>(() =>
    HEX_64.test(code) ? 'loading' : 'expired'
  );
  const [confirmCode, setConfirmCode] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const [busy, setBusy] = useState(false);

  const [personalRootId, setPersonalRootId] = useState('');
  const [scope, setScope] = useState<APIKeyScopeSelection>({
    root_resource_id: '',
  });
  const [disabledPerms, setDisabledPerms] = useState<string[]>([
    'resources:delete',
  ]);
  const [customNote, setCustomNote] = useState<string | null>(null);
  const note =
    customNote ?? tr('local') + ' · ' + format(new Date(), 'yyyy-MM-dd');

  useEffect(() => {
    if (!selectedNs && ns) setSelectedNs(ns);
  }, [selectedNs, ns]);

  const loadSession = useCallback(async () => {
    if (!HEX_64.test(code)) {
      setStatus('expired');
      return;
    }
    setLoadError(false);
    try {
      const response = await http.post('/agent-session/info', {
        auth_code: code,
      });
      setConfirmCode(response.confirm_code || '');
      setStatus(
        ['pending', 'denied', 'expired'].includes(response.status)
          ? response.status
          : 'processed'
      );
    } catch {
      setLoadError(true);
    }
  }, [code]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (!ns || status !== 'pending') return;
    const controller = new AbortController();
    fetchRootResources(ns, { signal: controller.signal })
      .then(roots => {
        if (controller.signal.aborted) return;
        const id = roots.private?.id;
        if (!id) {
          setSubmitError(true);
          return;
        }
        setPersonalRootId(id);
        setScope({ root_resource_id: id, resource_scope: 'resource' });
      })
      .catch(() => {
        if (!controller.signal.aborted) setSubmitError(true);
      });
    return () => controller.abort();
  }, [ns, status]);

  const permissions = API_KEY_PERMISSION_MATRIX.map(({ target, actions }) => ({
    target,
    permissions: actions.filter(
      action => !disabledPerms.includes(target + ':' + action)
    ),
  })).filter(row => row.permissions.length);

  async function decide(approve: boolean) {
    if (busy || (approve && !available)) return;
    setBusy(true);
    setSubmitError(false);
    try {
      const payload = approve
        ? {
            auth_code: code,
            approve: true,
            namespace_id: ns,
            attrs: { ...scope, note: note.trim(), permissions },
          }
        : { auth_code: code, approve: false };
      const res = await http.post('/agent-session/decide', payload);
      setStatus(
        res.status === 'approved' && approve
          ? 'approved'
          : ['expired', 'denied'].includes(res.status)
            ? res.status
            : 'processed'
      );
    } catch {
      setSubmitError(true);
    } finally {
      setBusy(false);
    }
  }

  if (status === 'loading') {
    return loadError ? (
      <button
        type="button"
        className="text-destructive"
        onClick={() => void loadSession()}
      >
        {tr('failed')}
      </button>
    ) : (
      <Spinner />
    );
  }

  const ok = status === 'approved';
  const Icon = ok
    ? Check
    : status === 'pending'
      ? Bot
      : status === 'expired'
        ? Clock3
        : Ban;
  const isDefault =
    disabledPerms.length === 1 && disabledPerms[0] === 'resources:delete';
  const header = (
    <h1 className="flex items-center justify-center gap-2 text-2xl font-medium">
      <Icon
        size={24}
        className={status === 'pending' ? 'text-muted-foreground' : undefined}
      />
      {tr(status === 'pending' ? 'title' : status)}
    </h1>
  );

  if (status !== 'pending') {
    return (
      <div className="flex flex-col gap-4 text-center text-sm">
        {header}
        <p className="text-muted-foreground">
          {ok
            ? tr('returnToAgent')
            : status === 'denied'
              ? tr('notGranted')
              : status === 'expired'
                ? tr('invalidLink')
                : null}
          {status !== 'processed' && <br />}
          {tr(ok ? 'next' : 'restart')}
        </p>
        {ok && (
          <>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-lg border bg-background p-4 text-right">
              <dt className="text-left text-muted-foreground">
                {tr('namespace')}
              </dt>
              <dd className="wrap-anywhere">
                {namespaces.find(n => n.id === ns)?.name}
              </dd>
              <dt className="text-left text-muted-foreground">
                {tr('access')}
              </dt>
              <dd>
                {tr(
                  scope.resource_scope === 'personal_and_team'
                    ? 'team'
                    : scope.root_resource_id === personalRootId
                      ? 'personal'
                      : 'selected'
                )}
              </dd>
            </dl>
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
  }

  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4 text-sm">
      {header}
      <p className="text-center text-muted-foreground">{tr('verify')}</p>
      <div className="rounded-lg border bg-background p-3 text-center text-2xl font-semibold tracking-widest">
        {confirmCode}
      </div>
      <div className="space-y-1">
        <span>{tr('namespace')}</span>
        <Select
          value={available ? ns : ''}
          onValueChange={value => {
            setSubmitError(false);
            setPersonalRootId('');
            setScope({ root_resource_id: '' });
            setSelectedNs(value);
          }}
        >
          <SelectTrigger className="w-full bg-background">
            <SelectValue placeholder={tr('unavailable')} />
          </SelectTrigger>
          <SelectContent position="popper" align="start" sideOffset={4}>
            {namespaces.map(n => (
              <SelectItem key={n.id} value={n.id}>
                {n.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        {tr('scope')}
        {personalRootId && (
          <APIKeyScopeSelect
            className="bg-background"
            key={ns}
            namespaceId={ns}
            value={scope}
            onChange={setScope}
            loading={busy}
          />
        )}
      </div>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
          {tr('operations')}
          <span className="flex items-center gap-1 text-muted-foreground">
            {tr(
              isDefault
                ? 'defaultScope'
                : disabledPerms.includes('resources:delete')
                  ? 'custom'
                  : 'deletionEnabled'
            )}
            <ChevronDown size={16} className="group-open:rotate-180" />
          </span>
        </summary>
        <div className="mt-2 space-y-4 rounded-md border bg-background p-4">
          {API_KEY_PERMISSION_MATRIX.map(({ target, actions }) => (
            <div
              key={target}
              className="flex flex-wrap items-center gap-x-3 gap-y-2"
            >
              <div>{t('api_key.permission_sections.' + target)}</div>
              <div className="flex flex-wrap gap-4">
                {actions.map(action => {
                  const key = target + ':' + action;
                  return (
                    <label
                      className={
                        action === 'delete'
                          ? 'flex items-center gap-1.5 text-destructive'
                          : 'flex items-center gap-1.5'
                      }
                      key={key}
                    >
                      <Checkbox
                        className="data-[state=checked]:border-primary data-[state=checked]:bg-primary text-primary-foreground"
                        checked={!disabledPerms.includes(key)}
                        onCheckedChange={checked =>
                          setDisabledPerms(prev =>
                            checked
                              ? prev.filter(k => k !== key)
                              : [...prev, key]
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
        {tr('keyName')}
        <Input
          className="mt-1 bg-background"
          maxLength={128}
          value={note}
          onChange={e => setCustomNote(e.target.value)}
        />
      </label>
      {submitError && (
        <p role="alert" className="text-center text-xs text-destructive">
          {tr(personalRootId ? 'failed' : 'refresh')}
        </p>
      )}
      <Button
        trackName="agent_authorize"
        disabled={
          busy ||
          !available ||
          !confirmCode ||
          !scope.root_resource_id ||
          !permissions.length
        }
        onClick={() => void decide(true)}
      >
        {tr('approve')}
      </Button>
      <Button
        trackName="agent_cancel"
        variant="outline"
        disabled={busy}
        onClick={() => void decide(false)}
      >
        {t('cancel')}
      </Button>
    </fieldset>
  );
}
