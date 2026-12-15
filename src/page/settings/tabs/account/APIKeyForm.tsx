import { format } from 'date-fns';
import { Bot, Check, Copy, Eye, EyeOff, Pencil, Trash } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import { Button } from '@/components/Button';
import { Checkbox } from '@/components/Checkbox';
import CopyMain from '@/components/copy';
import { HelpTooltip } from '@/components/help-tooltip';
import Loading from '@/components/loading';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import { IconButton } from '@/components/omnibox/IconButton';
import { SettingPageButton } from '@/components/omnibox/SettingPageButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
import { Alert, AlertDescription } from '@/components/ui/Alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/Label';
import { Spinner } from '@/components/ui/Spinner';
import useAPIKeys from '@/hooks/useApiKeys';
import useUser from '@/hooks/useUser';
import {
  type APIKey,
  type APIKeyAttrs,
  type APIKeyPermission,
  APIKeyPermissionTarget,
  APIKeyPermissionType,
  type CreateAPIKeyDto,
} from '@/interface';
import { getRelatedTime } from '@/lib/time';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { useSettingsToast } from '@/page/settings/SettingsToastProvider';
import { fetchRootResources } from '@/service/resource';

import { agentInstallUrl } from './agentInstallUrl';
import {
  APIKeyPermissionScope,
  type APIKeyPermissionScopeData,
  fetchAPIKeyPermissionScopes,
} from './APIKeyPermissionScope';
import { APIKeyScopeSelect } from './APIKeyScopeSelect';

function APIKeyInfoRow({
  label,
  children,
  className,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <span className="text-sm text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}

export const API_KEY_PERMISSION_MATRIX = [
  {
    target: APIKeyPermissionTarget.RESOURCES,
    actions: [
      APIKeyPermissionType.CREATE,
      APIKeyPermissionType.READ,
      APIKeyPermissionType.UPDATE,
      APIKeyPermissionType.DELETE,
    ],
  },
  {
    target: APIKeyPermissionTarget.CHAT,
    actions: [APIKeyPermissionType.CREATE],
  },
  {
    target: APIKeyPermissionTarget.TAGS,
    actions: [APIKeyPermissionType.CREATE, APIKeyPermissionType.READ],
  },
  {
    target: APIKeyPermissionTarget.SEARCH,
    actions: [APIKeyPermissionType.READ],
  },
] as const satisfies readonly {
  target: APIKeyPermissionTarget;
  actions: readonly APIKeyPermissionType[];
}[];

type ConfiguredAPIKeyPermissionTarget =
  (typeof API_KEY_PERMISSION_MATRIX)[number]['target'];

type APIKeyPermissionState = Record<
  ConfiguredAPIKeyPermissionTarget,
  APIKeyPermissionType[]
>;

interface APIKeyFormData {
  resource_scope?: 'resource' | 'personal_and_team';
  note: string;
  root_resource_id: string;
  permissions: APIKeyPermissionState;
}

const API_KEY_NOTE_MAX_LENGTH = 128;

const configuredPermissionTargets = new Set<string>(
  API_KEY_PERMISSION_MATRIX.map(({ target }) => target)
);

const isConfiguredPermissionTarget = (
  target: APIKeyPermission['target']
): target is ConfiguredAPIKeyPermissionTarget =>
  configuredPermissionTargets.has(target);

const createPermissionState = (
  permissions: APIKeyPermission[] = []
): APIKeyPermissionState => {
  const permissionMap = new Map(
    permissions.map(permission => [permission.target, permission.permissions])
  );

  return API_KEY_PERMISSION_MATRIX.reduce((state, { target, actions }) => {
    const selectedPermissions = permissionMap.get(target) ?? [];
    state[target] = actions.filter(action =>
      selectedPermissions.includes(action)
    );
    return state;
  }, {} as APIKeyPermissionState);
};

const createEmptyFormData = (): APIKeyFormData => ({
  note: '',
  root_resource_id: '',
  permissions: createPermissionState(),
});

const buildPermissionPayload = (
  permissions: APIKeyPermissionState,
  existingPermissions: APIKeyPermission[] = []
): APIKeyPermission[] => {
  const existingPermissionMap = new Map(
    existingPermissions.map(permission => [
      permission.target,
      permission.permissions,
    ])
  );
  const selectedPermissions = API_KEY_PERMISSION_MATRIX.reduce<
    APIKeyPermission[]
  >((payload, { target, actions }) => {
    const configuredPermissions = actions.filter(action =>
      permissions[target].includes(action)
    );
    const unknownExistingPermissions = (
      existingPermissionMap.get(target) ?? []
    ).filter(existingPermission => !actions.includes(existingPermission));
    const targetPermissions = [
      ...configuredPermissions,
      ...unknownExistingPermissions,
    ];

    if (targetPermissions.length > 0) {
      payload.push({
        target,
        permissions: targetPermissions,
      });
    }

    return payload;
  }, []);
  const unconfiguredPermissions = existingPermissions.filter(
    permission =>
      !isConfiguredPermissionTarget(permission.target) &&
      permission.permissions.length > 0
  );

  return [...selectedPermissions, ...unconfiguredPermissions];
};

const formatPermissionLabel = (value: string) =>
  value
    .split(/[_-]+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');

export function APIKeyForm() {
  const { showToast } = useSettingsToast();
  const { t, i18n } = useTranslation();
  const params = useParams();
  const { uid } = useUser();
  const namespaceId = params.namespace_id || '';

  const { apiKeys, loading, createAPIKey, patchAPIKey, deleteAPIKey } =
    useAPIKeys(uid!, namespaceId);

  const [copyState, setCopyState] = useState('copy');
  const copyTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    },
    []
  );
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [updateDialogOpen, setUpdateDialogOpen] = useState(false);
  const [visibleKeys, setVisibleKeys] = useState<Set<string>>(new Set());
  const [deleteDialogKey, setDeleteDialogKey] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [creating, setCreating] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [editingKey, setEditingKey] = useState<APIKey | null>(null);
  const [formData, setFormData] = useState<APIKeyFormData>(() =>
    createEmptyFormData()
  );
  const [personalRootId, setPersonalRootId] = useState('');
  useEffect(() => {
    setCreateDialogOpen(false);
    setUpdateDialogOpen(false);
    setEditingKey(null);
    setFormData(createEmptyFormData());
  }, [namespaceId]);
  useEffect(() => {
    const controller = new AbortController();
    setPersonalRootId('');
    fetchRootResources(namespaceId, { signal: controller.signal })
      .then(roots => {
        if (!controller.signal.aborted)
          setPersonalRootId(roots.private?.id ?? '');
      })
      .catch(() => {});
    return () => controller.abort();
  }, [namespaceId]);
  useEffect(() => {
    if (createDialogOpen && personalRootId) {
      setFormData(prev =>
        prev.root_resource_id
          ? prev
          : { ...prev, root_resource_id: personalRootId }
      );
    }
  }, [createDialogOpen, personalRootId]);
  const [permissionScopes, setPermissionScopes] = useState<
    Record<string, APIKeyPermissionScopeData>
  >({});
  const permissionScopeIdsKey = [
    ...new Set(apiKeys.map(key => key.attrs.root_resource_id).filter(Boolean)),
  ]
    .sort()
    .join(',');

  useEffect(() => {
    setPermissionScopes({});
    if (!namespaceId || !permissionScopeIdsKey) return;

    let cancelled = false;
    const controller = new AbortController();
    const resourceIds = permissionScopeIdsKey.split(',');

    void fetchAPIKeyPermissionScopes(
      namespaceId,
      resourceIds,
      controller.signal
    ).then(scopes => {
      if (cancelled) return;
      setPermissionScopes(scopes);
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [namespaceId, permissionScopeIdsKey]);

  const handleCreateAPIKey = async () => {
    if (creating) return;
    setErrorMessage('');
    if (formData.note.length > API_KEY_NOTE_MAX_LENGTH) {
      setErrorMessage(
        t('api_key.note_length_error', { max: API_KEY_NOTE_MAX_LENGTH })
      );
      return;
    }

    if (!uid || !namespaceId || !formData.root_resource_id) {
      setErrorMessage(t('api_key.create.validation_error'));
      return;
    }

    const permissions = buildPermissionPayload(formData.permissions);
    if (permissions.length === 0) {
      setErrorMessage(t('api_key.create.validation_error'));
      return;
    }

    setCreating(true);
    try {
      const attrs: APIKeyAttrs = {
        note: formData.note.trim(),
        root_resource_id: formData.root_resource_id,
        resource_scope: formData.resource_scope ?? 'resource',
        permissions,
      };

      const createData: CreateAPIKeyDto = {
        user_id: uid,
        namespace_id: namespaceId,
        attrs,
      };

      await createAPIKey(createData);
      showToast(t('api_key.create.success'), 'success');
      setCreateDialogOpen(false);
      setFormData(createEmptyFormData());
    } catch {
      setErrorMessage(t('api_key.create.error'));
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateAPIKey = async () => {
    if (updating) return;
    setErrorMessage('');
    if (formData.note.length > API_KEY_NOTE_MAX_LENGTH) {
      setErrorMessage(
        t('api_key.note_length_error', { max: API_KEY_NOTE_MAX_LENGTH })
      );
      return;
    }

    if (!editingKey || !formData.root_resource_id) {
      setErrorMessage(t('api_key.create.validation_error'));
      return;
    }

    const permissions = buildPermissionPayload(
      formData.permissions,
      editingKey.attrs.permissions
    );
    if (permissions.length === 0) {
      setErrorMessage(t('api_key.create.validation_error'));
      return;
    }

    setUpdating(true);
    try {
      const attrs: APIKeyAttrs = {
        note: formData.note.trim(),
        root_resource_id: formData.root_resource_id,
        resource_scope: formData.resource_scope ?? 'resource',
        permissions,
      };

      await patchAPIKey(editingKey.id, attrs);
      showToast(t('api_key.update.success'), 'success');
      setUpdateDialogOpen(false);
      setEditingKey(null);
      setFormData(createEmptyFormData());
    } catch {
      setErrorMessage(t('api_key.update.error'));
    } finally {
      setUpdating(false);
    }
  };

  const handleDeleteAPIKey = async (key: APIKey) => {
    if (deleting) return;
    setErrorMessage('');
    setDeleting(true);
    try {
      await deleteAPIKey(key.id);
      showToast(t('api_key.delete.success'), 'success');
      setDeleteDialogKey(null);
    } catch {
      setErrorMessage(t('api_key.delete.error'));
    } finally {
      setDeleting(false);
    }
  };

  const handleEditClick = (key: APIKey) => {
    setEditingKey(key);
    setFormData({
      note: key.attrs.note ?? '',
      root_resource_id: key.attrs.root_resource_id,
      resource_scope: key.attrs.resource_scope,
      permissions: createPermissionState(key.attrs.permissions),
    });
    setUpdateDialogOpen(true);
  };

  const handleCreateDialogOpenChange = (open: boolean) => {
    if (creating) return;
    setErrorMessage('');
    setCreateDialogOpen(open);
    setFormData(createEmptyFormData());
  };

  const handleUpdateDialogOpenChange = (open: boolean) => {
    if (updating) return;
    setErrorMessage('');
    setUpdateDialogOpen(open);

    if (!open) {
      setEditingKey(null);
      setFormData(createEmptyFormData());
    }
  };

  const toggleKeyVisibility = (keyId: string) => {
    const newVisibleKeys = new Set(visibleKeys);
    if (newVisibleKeys.has(keyId)) {
      newVisibleKeys.delete(keyId);
    } else {
      newVisibleKeys.add(keyId);
    }
    setVisibleKeys(newVisibleKeys);
  };

  const maskKey = (key: string) => {
    return key.substring(0, 7) + '********' + key.substring(key.length - 4);
  };

  const handlePermissionChange = (
    target: ConfiguredAPIKeyPermissionTarget,
    permission: APIKeyPermissionType,
    checked: boolean
  ) => {
    setFormData(prev => {
      const targetPermissions = prev.permissions[target];

      return {
        ...prev,
        permissions: {
          ...prev.permissions,
          [target]: checked
            ? Array.from(new Set([...targetPermissions, permission]))
            : targetPermissions.filter(p => p !== permission),
        },
      };
    });
  };

  const getPermissionTargetLabel = (target: string) =>
    t(`api_key.permission_targets.${target}`, {
      defaultValue: formatPermissionLabel(target),
    });

  const getPermissionSectionLabel = (
    target: ConfiguredAPIKeyPermissionTarget
  ) =>
    t(`api_key.permission_sections.${target}`, {
      defaultValue: getPermissionTargetLabel(target),
    });

  const getPermissionTypeLabel = (permission: string) =>
    t(`api_key.permission_types.${permission}`, {
      defaultValue: formatPermissionLabel(permission),
    });

  const renderPermissionControls = (idPrefix: string) => (
    <div className="space-y-4">
      {API_KEY_PERMISSION_MATRIX.map(({ target, actions }) => (
        <div key={target} className="space-y-2">
          <Label>{getPermissionSectionLabel(target)}</Label>
          <div className="flex flex-wrap gap-3">
            {actions.map(permission => {
              const checkboxId = `${idPrefix}-${target}-${permission}`;

              return (
                <div key={permission} className="flex items-center space-x-2">
                  <Checkbox
                    id={checkboxId}
                    checked={formData.permissions[target].includes(permission)}
                    onCheckedChange={checked => {
                      trackButtonClick('settings_api_key_select', {
                        permission,
                      });
                      handlePermissionChange(target, permission, !!checked);
                    }}
                  />
                  <Label htmlFor={checkboxId}>
                    {getPermissionTypeLabel(permission)}
                  </Label>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );

  const renderNoteField = (id: string) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{t('api_key.note')}</Label>
        <span className="text-xs text-muted-foreground">
          {formData.note.length}/{API_KEY_NOTE_MAX_LENGTH}
        </span>
      </div>
      <Input
        id={id}
        value={formData.note}
        maxLength={API_KEY_NOTE_MAX_LENGTH}
        placeholder={t('api_key.note_placeholder')}
        onChange={event =>
          setFormData(prev => ({
            ...prev,
            note: event.target.value,
          }))
        }
      />
    </div>
  );

  if (loading) {
    return <Loading />;
  }

  return (
    <div className="space-y-4">
      <div className="flex w-full items-center justify-between">
        <div className="flex flex-col gap-2.5">
          <h3 className="text-base font-semibold text-foreground">
            {t('setting.api_key')}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t('api_key.description')}
          </p>
        </div>

        <SettingPageButton
          trackName="settings_api_key_open"
          onClick={() => handleCreateDialogOpenChange(true)}
        >
          {t('create')}
        </SettingPageButton>
        <Dialog
          open={createDialogOpen}
          onOpenChange={handleCreateDialogOpenChange}
        >
          <DialogContent
            data-product-dialog="api_key_create_dialog"
            closeDisabled={creating}
            outsideCloseTrackName="settings_overlay_close"
            outsideCloseTarget="api_key"
            className="w-[90%] max-w-2xl sm:max-w-2xl max-h-[90svh] overflow-y-auto rounded-md"
          >
            <DialogHeader>
              <DialogTitle>{t('api_key.create.title')}</DialogTitle>
              <DialogDescription>
                {t('api_key.create.description')}
              </DialogDescription>
            </DialogHeader>

            <div className="min-w-0 space-y-4">
              {renderNoteField('api_key_note')}

              <div className="space-y-2">
                <div className="flex items-center gap-1">
                  <Label htmlFor="root_resource_id">
                    {t('api_key.permission_scope')}
                  </Label>
                  <HelpTooltip
                    content={t('api_key.permission_scope_tooltip')}
                  />
                </div>
                <APIKeyScopeSelect
                  namespaceId={namespaceId}
                  value={formData}
                  loading={creating}
                  onChange={selection =>
                    setFormData(prev => ({ ...prev, ...selection }))
                  }
                />
              </div>

              {renderPermissionControls('create')}
            </div>

            {errorMessage && (
              <Alert variant="destructive">
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                trackName="settings_api_key_cancel"
                type="button"
                variant="outline"
                disabled={creating}
                onClick={() => handleCreateDialogOpenChange(false)}
              >
                {t('cancel')}
              </Button>
              <Button
                trackName="settings_api_key_create"
                data-dialog-values={JSON.stringify({
                  resource_scope: formData.resource_scope ?? 'resource',
                  permission_count: buildPermissionPayload(
                    formData.permissions
                  ).reduce(
                    (count, entry) => count + entry.permissions.length,
                    0
                  ),
                })}
                onClick={handleCreateAPIKey}
                loading={creating}
                variant="default"
              >
                {creating ? t('creating') : t('create')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={updateDialogOpen}
          onOpenChange={handleUpdateDialogOpenChange}
        >
          <DialogContent
            data-product-dialog="api_key_edit_dialog"
            closeDisabled={updating}
            outsideCloseTrackName="settings_overlay_close"
            outsideCloseTarget="api_key"
            className="w-[90%] max-w-2xl sm:max-w-2xl max-h-[90svh] overflow-y-auto rounded-md"
          >
            <DialogHeader>
              <DialogTitle>{t('api_key.update.title')}</DialogTitle>
              <DialogDescription>
                {t('api_key.update.description')}
              </DialogDescription>
            </DialogHeader>

            <div className="min-w-0 space-y-4">
              {renderNoteField('update_api_key_note')}

              <div className="space-y-2">
                <div className="flex items-center gap-1">
                  <Label htmlFor="update_root_resource_id">
                    {t('api_key.permission_scope')}
                  </Label>
                  <HelpTooltip
                    content={t('api_key.permission_scope_tooltip')}
                  />
                </div>
                <APIKeyScopeSelect
                  namespaceId={namespaceId}
                  value={formData}
                  loading={updating}
                  onChange={selection =>
                    setFormData(prev => ({ ...prev, ...selection }))
                  }
                />
              </div>

              {renderPermissionControls('update')}
            </div>

            {errorMessage && (
              <Alert variant="destructive">
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                trackName="settings_api_key_cancel"
                type="button"
                variant="outline"
                disabled={updating}
                onClick={() => handleUpdateDialogOpenChange(false)}
              >
                {t('cancel')}
              </Button>
              <Button
                trackName="settings_api_key_save"
                data-dialog-values={JSON.stringify({
                  resource_scope: formData.resource_scope ?? 'resource',
                  permission_count: buildPermissionPayload(
                    formData.permissions,
                    editingKey?.attrs.permissions
                  ).reduce(
                    (count, entry) => count + entry.permissions.length,
                    0
                  ),
                })}
                onClick={handleUpdateAPIKey}
                loading={updating}
                variant="default"
              >
                {updating ? t('updating') : t('update')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border p-4">
        <div>
          <h4 className="flex items-center gap-2 text-sm font-medium">
            <Bot size={18} />
            {t('agentSetup.connect')}
          </h4>
          <p className="mt-2 text-xs text-muted-foreground">
            {t('agentSetup.intro')}
          </p>
        </div>
        <Button
          trackName="settings_agent_copy"
          className="min-w-32"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                t('agentSetup.prompt', {
                  url: agentInstallUrl(window.location.origin),
                })
              );
              setCopyState('copied');
            } catch {
              setCopyState('failed');
            }
            if (copyTimerRef.current !== null) {
              window.clearTimeout(copyTimerRef.current);
            }
            copyTimerRef.current = window.setTimeout(() => {
              copyTimerRef.current = null;
              setCopyState('copy');
            }, 3000);
          }}
        >
          {copyState === 'copied' ? <Check size={16} /> : <Copy size={16} />}
          <span aria-live="polite">{t('agentSetup.' + copyState)}</span>
        </Button>
      </div>
      {apiKeys.length === 0 ? (
        <div className="rounded-md border border-border p-6 text-center">
          <p className="text-sm text-muted-foreground">{t('api_key.empty')}</p>
        </div>
      ) : (
        apiKeys.map(key => (
          <div
            key={key.id}
            data-testid="api-key-card"
            className="rounded-md border border-border p-5"
          >
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-col gap-1">
                  <span className="break-all text-sm font-semibold text-foreground">
                    {visibleKeys.has(key.id) ? key.value : maskKey(key.value)}
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <time
                        dateTime={key.created_at}
                        className="text-xs text-muted-foreground"
                      >
                        {key.created_at
                          ? getRelatedTime(new Date(key.created_at), i18n)
                          : '-'}
                      </time>
                    </TooltipTrigger>
                    <TooltipContent>
                      {key.created_at
                        ? format(
                            new Date(key.created_at),
                            'yyyy-MM-dd HH:mm:ss'
                          )
                        : '-'}
                    </TooltipContent>
                  </Tooltip>
                </div>

                <div className="flex items-center gap-1 lg:gap-4">
                  <IconButton
                    trackName="settings_api_key_toggle"
                    size="sm"
                    tone="sidebar"
                    label={
                      visibleKeys.has(key.id)
                        ? t('api_key.hide')
                        : t('api_key.show')
                    }
                    onClick={() => toggleKeyVisibility(key.id)}
                  >
                    {visibleKeys.has(key.id) ? <EyeOff /> : <Eye />}
                  </IconButton>

                  <CopyMain
                    content={key.value}
                    tooltip={t('copy.title')}
                    trackName="settings_api_key_copy"
                  />

                  <IconButton
                    trackName="settings_api_key_edit"
                    size="sm"
                    tone="sidebar"
                    label={t('edit')}
                    onClick={() => handleEditClick(key)}
                  >
                    <Pencil />
                  </IconButton>

                  <AlertDialog
                    open={deleteDialogKey === key.id}
                    onOpenChange={open => {
                      if (!deleting) {
                        setErrorMessage('');
                        setDeleteDialogKey(open ? key.id : null);
                      }
                    }}
                  >
                    <IconButton
                      trackName="settings_api_key_delete"
                      size="sm"
                      tone="sidebar"
                      label={t('delete')}
                      destructive
                      onClick={() => {
                        setErrorMessage('');
                        setDeleteDialogKey(key.id);
                      }}
                    >
                      <Trash />
                    </IconButton>
                    <AlertDialogContent
                      data-product-dialog="api_key_delete_dialog"
                      className="w-[85%] max-w-sm sm:max-w-sm rounded-md"
                    >
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          {t('api_key.delete.confirm.title')}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          {t('api_key.delete.confirm.description')}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      {errorMessage && (
                        <Alert variant="destructive">
                          <AlertDescription>{errorMessage}</AlertDescription>
                        </Alert>
                      )}
                      <AlertDialogFooter>
                        <AlertDialogCancel asChild>
                          <Button
                            trackName="settings_api_key_cancel"
                            variant="outline"
                            disabled={deleting}
                          >
                            {t('cancel')}
                          </Button>
                        </AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          disabled={deleting}
                          onClick={event => {
                            event.preventDefault();
                            trackButtonClick('settings_api_key_confirm');
                            void handleDeleteAPIKey(key);
                          }}
                        >
                          {deleting && <Spinner className="mr-2" />}
                          {t('delete')}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>

              <APIKeyInfoRow
                label={t('api_key.permission_scope')}
                className="min-w-0"
              >
                <APIKeyPermissionScope
                  namespaceId={namespaceId}
                  resourceId={key.attrs.root_resource_id}
                  combined={key.attrs.resource_scope === 'personal_and_team'}
                  scope={permissionScopes[key.attrs.root_resource_id]}
                />
              </APIKeyInfoRow>

              {key.attrs.note && (
                <APIKeyInfoRow label={t('api_key.note')}>
                  <span className="whitespace-pre-wrap wrap-break-word text-sm font-semibold text-foreground">
                    {key.attrs.note}
                  </span>
                </APIKeyInfoRow>
              )}

              {key.attrs.related_app_id && (
                <APIKeyInfoRow label={t('api_key.related_application')}>
                  <span className="text-sm font-semibold text-foreground">
                    {t(`applications.app_names.${key.attrs.related_app_id}`, {
                      defaultValue: key.attrs.related_app_id,
                    })}
                  </span>
                </APIKeyInfoRow>
              )}

              <APIKeyInfoRow label={t('api_key.permissions')}>
                <div className="flex flex-col gap-3">
                  {key.attrs.permissions.map(perm => (
                    <div key={perm.target} className="flex flex-col gap-1.5">
                      <span className="text-sm font-semibold text-foreground">
                        {getPermissionTargetLabel(perm.target)}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {perm.permissions.map(permission => (
                          <div
                            key={permission}
                            className="inline-flex h-6 items-center justify-center rounded-lg border border-border px-2 py-0.5"
                          >
                            <span className="text-xs font-medium text-muted-foreground">
                              {getPermissionTypeLabel(permission)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </APIKeyInfoRow>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
