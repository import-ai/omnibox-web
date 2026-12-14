import axios from 'axios';
import { CircleHelp } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import { Button } from '@/components/Button';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import { SettingPageButton } from '@/components/omnibox/SettingPageButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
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
import { Separator } from '@/components/ui/Separator';
import { Spinner } from '@/components/ui/Spinner';
import { useApplicationIdentity } from '@/hooks/useApplicationIdentity';
import useApplications from '@/hooks/useApplications';
import { Application } from '@/interface';
import { useBehaviorSurface } from '@/lib/behaviorTracking';
import { getDocsLink } from '@/lib/getDocsLink.ts';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { useSettingsToast } from '@/page/settings/SettingsToastProvider';

import { AlreadyBoundDialog } from './AlreadyBoundDialog';
import {
  APPLICATION_ORDER,
  isSupportedApplicationId,
  sortApplicationsForDisplay,
} from './applicationOrder';
import { beginCodeBind } from './beginCodeBind';
import {
  beginQrCodeBind,
  isQrCodeExpired,
  WECHAT_OA_APP_ID,
} from './beginQrCodeBind';
import { BindDialog } from './BindDialog';
import { QRCodeBindDialog } from './QRCodeBindDialog';

type ApplicationState = 'unbound' | 'binding_in_progress' | 'bound';

function getLocalizedAppName(appId: string, t: any): string {
  const appName = t(`applications.app_names.${appId}`, { defaultValue: '' });
  if (!appName) {
    throw new Error(t('applications.unsupported_app', { app_id: appId }));
  }
  return appName;
}

function validateAppId(appId: string): void {
  if (!isSupportedApplicationId(appId)) {
    throw new Error(`Unsupported assistant type: ${appId}`);
  }
}

function getConfirmAppName(
  application: Application,
  t: (key: string, options?: Record<string, string>) => string
) {
  try {
    validateAppId(application.app_id);
    return getLocalizedAppName(application.app_id, t);
  } catch {
    return application.app_id;
  }
}

function getApplicationState(application: Application): ApplicationState {
  if (!application.id) {
    return 'unbound';
  }

  if (application.attrs?.key && !application.api_key_id) {
    return 'binding_in_progress';
  }

  if (application.api_key_id) {
    return 'bound';
  }

  return 'unbound';
}

// Check if app uses QR code binding (wechat_clawbot)
function isQRCodeBinding(appId: string): boolean {
  return appId === 'wechat_clawbot';
}

const APPLICATION_DOC_PATHS: Record<string, string> = {
  wechat_bot: 'wechat-assistant',
  qq_bot: 'qq-assistant',
  wechat_clawbot: 'wechat-clawbot',
  [WECHAT_OA_APP_ID]: 'wechat-ai-assistant',
};

interface ApplicationsFormProps {
  active?: boolean;
  autoAction?: {
    type: 'bind';
    appId: string;
  };
}

export function ApplicationsForm({
  active = true,
  autoAction,
}: ApplicationsFormProps) {
  const { showToast } = useSettingsToast();
  const { t, i18n } = useTranslation();
  const params = useParams();
  const namespaceId = params.namespace_id || '';
  const accountId = useApplicationIdentity();

  const [bindingLoading, setBindingLoading] = useState(false);
  const [unbindingLoading, setUnbindingLoading] = useState(false);
  const [cancelingLoading, setCancelingLoading] = useState(false);
  const [bindDialogOpen, setBindDialogOpen] = useState(false);
  const [qrBindDialogOpen, setQrBindDialogOpen] = useState(false);
  const [alreadyBoundDialogOpen, setAlreadyBoundDialogOpen] = useState(false);
  const [bindingCode, setBindingCode] = useState('');
  const [qrcodeContent, setQrcodeContent] = useState('');
  const [currentAppId, setCurrentAppId] = useState<string>('');
  useBehaviorSurface({ scope: 'surface', target: 'applications', active });
  useBehaviorSurface({
    scope: 'surface',
    target: 'application_binding',
    active:
      active && (bindDialogOpen || qrBindDialogOpen || alreadyBoundDialogOpen),
    props: { app_id: currentAppId },
  });
  const [currentBindingApplication, setCurrentBindingApplication] =
    useState<Application | null>(null);
  const [confirmApplication, setConfirmApplication] =
    useState<Application | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    'unbind' | 'cancel' | null
  >(null);

  // Track if autoAction has been processed to prevent re-triggering
  const autoActionProcessedRef = useRef(false);
  const bindRequestSequenceRef = useRef(0);

  const unbindSession = useMemo(
    () => ({ active, notified: new Set<string>() }),
    [namespaceId, active, accountId]
  );

  const sessionRef = useRef(unbindSession);
  sessionRef.current = unbindSession;
  const isCurrentSession = useCallback(
    () => unbindSession.active && sessionRef.current === unbindSession,
    [unbindSession]
  );

  useEffect(() => {
    unbindSession.active = active;
    bindRequestSequenceRef.current += 1;
    setBindDialogOpen(false);
    setQrBindDialogOpen(false);
    setAlreadyBoundDialogOpen(false);
    setCurrentBindingApplication(null);
    setBindingCode('');
    setQrcodeContent('');
    setCurrentAppId('');
    setBindingLoading(false);
    setCancelingLoading(false);
    setConfirmApplication(null);
    setConfirmAction(null);
    setUnbindingLoading(false);
    return () => {
      unbindSession.active = false;
    };
  }, [active, unbindSession]);

  const completeUnbind = useCallback(
    (removed: Application[], source: 'remote' | 'local' = 'remote') => {
      if (!isCurrentSession()) return;
      setConfirmApplication(current =>
        removed.some(application => application.id === current?.id)
          ? null
          : current
      );
      const unseen = removed.filter(
        application =>
          !unbindSession.notified.has(`${application.app_id}:${application.id}`)
      );
      if (document.visibilityState === 'visible' && unseen.length) {
        unseen.forEach(application =>
          unbindSession.notified.add(`${application.app_id}:${application.id}`)
        );
        showToast(
          t(
            source === 'remote'
              ? 'applications.unbind.remote_success'
              : 'applications.unbind.success'
          ),
          'success'
        );
      }
    },
    [isCurrentSession, unbindSession, showToast, t]
  );

  const {
    applications,
    loading,
    bindApplication,
    unbindApplication,
    checkApplicationStatus,
    refetch,
  } = useApplications(namespaceId, {
    active,
    syncBindingIds: APPLICATION_ORDER,
    onUnbound: completeUnbind,
  });

  const handleBind = async (application: Application) => {
    const bindRequestSequence = ++bindRequestSequenceRef.current;
    const isCurrentBindRequest = () =>
      bindRequestSequence === bindRequestSequenceRef.current &&
      isCurrentSession();

    try {
      setBindingLoading(true);
      setCurrentAppId(application.app_id);

      // Check if already bound
      const state = getApplicationState(application);
      if (state === 'bound') {
        setAlreadyBoundDialogOpen(true);
        return;
      }

      if (application.app_id === WECHAT_OA_APP_ID) {
        const existingQrCode = application.attrs?.qrcode_content;
        const canResumeExistingBinding =
          Boolean(existingQrCode) && !isQrCodeExpired(application.attrs);
        setQrcodeContent(
          canResumeExistingBinding ? (existingQrCode ?? '') : ''
        );
        setCurrentBindingApplication(
          canResumeExistingBinding ? application : null
        );
        setQrBindDialogOpen(true);

        const result = await beginQrCodeBind(
          application,
          appId => {
            if (!isCurrentBindRequest()) {
              throw new DOMException('Obsolete binding request', 'AbortError');
            }
            return bindApplication(appId);
          },
          unbindApplication
        );
        if (!isCurrentBindRequest()) {
          return;
        }
        if (result.status === 'already_bound') {
          setQrBindDialogOpen(false);
          setQrcodeContent('');
          setCurrentBindingApplication(null);
          setAlreadyBoundDialogOpen(true);
          return;
        }
        setQrcodeContent(result.qrcodeContent);
        setCurrentBindingApplication(result.application);
        showToast(
          t(
            result.resumed
              ? 'applications.bind.continue'
              : 'applications.bind.initiated'
          ),
          'success'
        );
        return;
      }

      // Handle QR code binding (wechat_clawbot)
      if (isQRCodeBinding(application.app_id)) {
        // Check if there's already a session_key in progress
        if (
          application.attrs?.session_key &&
          application.attrs?.qrcode_content
        ) {
          // Use existing qrcode content
          setQrcodeContent(application.attrs.qrcode_content);
          setCurrentBindingApplication(application);
          setQrBindDialogOpen(true);
          showToast(t('applications.bind.continue'), 'success');
        } else {
          // Start new binding process
          const response = await bindApplication(application.app_id);
          if (!isCurrentBindRequest()) {
            return;
          }
          setQrcodeContent(response.attrs?.qrcode_content || '');
          setCurrentBindingApplication(response);
          setQrBindDialogOpen(true);
          showToast(t('applications.bind.initiated'), 'success');
        }
        return;
      }

      // Handle code-based binding (wechat_bot, qq_bot)
      const result = await beginCodeBind(application, bindApplication);
      if (!isCurrentBindRequest()) {
        return;
      }
      if (result.status === 'already_bound') {
        setAlreadyBoundDialogOpen(true);
        return;
      }
      setBindingCode(result.code);
      setCurrentBindingApplication(result.application);
      setBindDialogOpen(true);
      showToast(
        t(
          result.resumed
            ? 'applications.bind.continue'
            : 'applications.bind.initiated'
        ),
        'success'
      );
    } catch {
      if (!isCurrentBindRequest()) {
        return;
      }
      if (application.app_id === WECHAT_OA_APP_ID) {
        setQrBindDialogOpen(false);
        setQrcodeContent('');
        setCurrentBindingApplication(null);
      }
      showToast(t('applications.bind.error'), 'error');
    } finally {
      if (isCurrentBindRequest()) {
        setBindingLoading(false);
      }
    }
  };

  const handleUnbind = async (application: Application) => {
    try {
      setUnbindingLoading(true);
      await unbindApplication(application.id);
      completeUnbind([application], 'local');
    } catch (error) {
      if (!isCurrentSession()) return;
      if (
        isSupportedApplicationId(application.app_id) &&
        axios.isAxiosError(error) &&
        error.response?.status === 404 &&
        error.response?.data?.code === 'app_authorization_not_found'
      ) {
        const refreshed = await refetch({ background: true });
        if (!isCurrentSession()) return;
        const current = refreshed?.find(
          item => item.app_id === application.app_id
        );
        if (current && !current.id) {
          completeUnbind([application]);
          return;
        }
        if (current?.id && current.id !== application.id) {
          setConfirmApplication(null);
          setConfirmAction(null);
          showToast(t('applications.unbind.state_changed'), 'success');
          return;
        }
      }
      showToast(t('applications.unbind.error'), 'error');
    } finally {
      if (isCurrentSession()) setUnbindingLoading(false);
    }
  };

  const handleBindingComplete = async () => {
    if (!isCurrentSession()) return;
    const sequence = ++bindRequestSequenceRef.current;
    setBindDialogOpen(false);
    setQrBindDialogOpen(false);
    setCurrentBindingApplication(null);
    setBindingCode('');
    setQrcodeContent('');
    setCurrentAppId('');
    await refetch();
    if (isCurrentSession() && sequence === bindRequestSequenceRef.current) {
      showToast(t('applications.bind.success'), 'success');
    }
  };

  const handleCancelBind = async (application: Application) => {
    try {
      setCancelingLoading(true);
      await unbindApplication(application.id);
      if (!isCurrentSession()) return;
      setConfirmApplication(null);
      setConfirmAction(null);
      showToast(t('applications.bind.cancel.success'), 'success');
    } catch {
      if (isCurrentSession())
        showToast(t('applications.unbind.error'), 'error');
    } finally {
      if (isCurrentSession()) setCancelingLoading(false);
    }
  };

  const handleDocsClick = (appId: string) => {
    const docPath = APPLICATION_DOC_PATHS[appId];
    if (!docPath) return;

    const url = getDocsLink(`/applications/${docPath}`, i18n.language);
    window.open(url, '_blank');
  };

  // Reset the processed flag when autoAction changes
  useEffect(() => {
    autoActionProcessedRef.current = false;
  }, [autoAction, namespaceId]);

  // Auto-trigger binding when autoAction is provided (only once)
  useEffect(() => {
    if (
      active &&
      autoAction &&
      autoAction.type === 'bind' &&
      !loading &&
      applications.length > 0 &&
      !autoActionProcessedRef.current
    ) {
      const targetApp = applications.find(
        app => app.app_id === autoAction.appId
      );
      if (targetApp) {
        autoActionProcessedRef.current = true;
        handleBind(targetApp);
      }
    }
  }, [active, autoAction, loading, applications]);

  const displayedApplications = sortApplicationsForDisplay(applications);

  if (loading) {
    return (
      <div className="flex size-full items-center justify-center">
        <Spinner className="size-6 text-muted-foreground" />
      </div>
    );
  }

  return (
    <>
      <div
        data-business-target={active ? 'applications' : undefined}
        className="space-y-2"
      >
        <div className="flex flex-col gap-2.5">
          <h3 className="text-base font-semibold text-foreground">
            {t('applications.title')}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t('applications.description')}
          </p>
        </div>

        <Separator className="my-6" />

        {applications.length === 0 ? (
          <div className="py-8 text-center">
            <p className="text-sm text-muted-foreground">
              {t('applications.empty')}
            </p>
          </div>
        ) : (
          displayedApplications.map((application: Application) => {
            const state = getApplicationState(application);
            const isBound = state === 'bound';
            const docPath = APPLICATION_DOC_PATHS[application.app_id];

            let appDisplayName: string;
            let hasError = false;

            try {
              validateAppId(application.app_id);
              appDisplayName = getLocalizedAppName(application.app_id, t);
            } catch {
              appDisplayName = application.app_id;
              hasError = true;
            }

            return (
              <div
                key={application.app_id}
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-2 py-2"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-sm font-medium leading-5 text-foreground">
                      {appDisplayName}
                    </span>
                    {!hasError && docPath && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label={t('footer.docs')}
                            onClick={event => {
                              trackButtonClick('settings_application_open', {
                                app_id: application.app_id,
                              });
                              const handleClick = () =>
                                handleDocsClick(application.app_id);
                              if (typeof handleClick === 'function') {
                                (handleClick as (value?: typeof event) => void)(
                                  event
                                );
                              }
                            }}
                            className={cn(
                              sidebarToolbarIconButtonClassName,
                              'self-center hover:bg-transparent'
                            )}
                          >
                            <CircleHelp className="size-4 text-muted-foreground" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top">
                          {t('footer.docs')}
                        </TooltipContent>
                      </Tooltip>
                    )}
                    {!hasError && (
                      <span className="min-w-0 break-words text-sm font-normal leading-5 text-muted-foreground">
                        {t(`applications.status.${state}`)}
                      </span>
                    )}
                    {hasError && (
                      <span className="min-w-0 break-words text-sm font-normal leading-5 text-muted-foreground">
                        {t('applications.unsupported_app', {
                          app_id: application.app_id,
                        })}
                      </span>
                    )}
                  </div>
                  {!hasError && (
                    <p className="whitespace-normal text-xs leading-4 text-muted-foreground">
                      {t('applications.connection_description', {
                        platform: t(
                          `applications.scan_via.${application.app_id}`
                        ),
                      })}
                    </p>
                  )}
                </div>

                {hasError ? (
                  <SettingPageButton disabled variant="outline">
                    {t('applications.unbind.button')}
                  </SettingPageButton>
                ) : isBound ? (
                  <SettingPageButton
                    trackName="settings_binding_remove"
                    trackProps={{
                      app_id: application.app_id,
                      action: 'unbind',
                    }}
                    variant="outline"
                    onClick={() => {
                      setConfirmApplication(application);
                      setConfirmAction('unbind');
                    }}
                  >
                    {t('applications.unbind.button')}
                  </SettingPageButton>
                ) : state === 'binding_in_progress' ? (
                  <div className="flex gap-2">
                    <SettingPageButton
                      trackName="settings_binding_create"
                      trackProps={{
                        app_id: application.app_id,
                        action: 'bind',
                      }}
                      onClick={() => handleBind(application)}
                      disabled={
                        bindingLoading && currentAppId === application.app_id
                      }
                    >
                      {bindingLoading &&
                        currentAppId === application.app_id && (
                          <Spinner className="mr-2" />
                        )}
                      {t('applications.bind.button')}
                    </SettingPageButton>
                    <SettingPageButton
                      trackName="settings_binding_cancel"
                      trackProps={{
                        app_id: application.app_id,
                        action: 'cancel_bind',
                      }}
                      variant="outline"
                      onClick={() => {
                        setConfirmApplication(application);
                        setConfirmAction('cancel');
                      }}
                    >
                      {t('applications.bind.cancel_button')}
                    </SettingPageButton>
                  </div>
                ) : (
                  <SettingPageButton
                    trackName="settings_binding_create"
                    trackProps={{ app_id: application.app_id, action: 'bind' }}
                    onClick={() => handleBind(application)}
                    disabled={
                      bindingLoading && currentAppId === application.app_id
                    }
                  >
                    {bindingLoading && currentAppId === application.app_id && (
                      <Spinner className="mr-2" />
                    )}
                    {t('applications.bind.button')}
                  </SettingPageButton>
                )}
              </div>
            );
          })
        )}
      </div>

      <BindDialog
        active={active}
        open={bindDialogOpen}
        onOpenChange={open => {
          setBindDialogOpen(open);
          if (!open) {
            bindRequestSequenceRef.current += 1;
            setBindingLoading(false);
          }
        }}
        bindingCode={bindingCode}
        urlLink={currentBindingApplication?.attrs?.url_link}
        applicationId={currentBindingApplication?.id || ''}
        appId={currentAppId}
        checkApplicationStatus={checkApplicationStatus}
        onBindingComplete={handleBindingComplete}
      />

      <QRCodeBindDialog
        active={active}
        open={qrBindDialogOpen}
        onOpenChange={open => {
          setQrBindDialogOpen(open);
          if (!open) {
            bindRequestSequenceRef.current += 1;
            setBindingLoading(false);
          }
        }}
        qrcodeContent={qrcodeContent}
        applicationId={currentBindingApplication?.id || ''}
        appId={currentAppId}
        checkApplicationStatus={checkApplicationStatus}
        onBindingComplete={handleBindingComplete}
      />

      <AlreadyBoundDialog
        open={alreadyBoundDialogOpen}
        onOpenChange={setAlreadyBoundDialogOpen}
        appId={currentAppId}
      />
      <AlertDialog
        open={confirmApplication !== null}
        onOpenChange={open => {
          if (!open && !unbindingLoading && !cancelingLoading) {
            setConfirmApplication(null);
            setConfirmAction(null);
          }
        }}
      >
        <AlertDialogContent
          data-product-dialog="app_binding_confirm_dialog"
          data-dialog-params={JSON.stringify({
            app_id: currentAppId,
            mode: confirmAction,
          })}
          className="w-[85%] max-w-sm sm:max-w-sm"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(
                confirmAction === 'cancel'
                  ? 'applications.bind.cancel.confirm.title'
                  : 'applications.unbind.confirm.title'
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                confirmAction === 'cancel'
                  ? 'applications.bind.cancel.confirm.description'
                  : 'applications.unbind.confirm.description',
                {
                  name: confirmApplication
                    ? getConfirmAppName(confirmApplication, t)
                    : '',
                }
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button
                trackName="settings_binding_cancel"
                trackProps={{
                  app_id: confirmApplication?.app_id,
                  action: confirmAction === 'cancel' ? 'cancel_bind' : 'unbind',
                }}
                variant="outline"
                disabled={unbindingLoading || cancelingLoading}
              >
                {t('cancel')}
              </Button>
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={unbindingLoading || cancelingLoading}
              onClick={event => {
                event.preventDefault();
                if (!confirmApplication) return;
                trackButtonClick('settings_binding_confirm', {
                  app_id: confirmApplication.app_id,
                  action: confirmAction === 'cancel' ? 'cancel_bind' : 'unbind',
                });
                if (confirmAction === 'cancel') {
                  void handleCancelBind(confirmApplication);
                  return;
                }
                void handleUnbind(confirmApplication);
              }}
            >
              {(unbindingLoading || cancelingLoading) && (
                <Spinner className="mr-2" />
              )}
              {t(
                confirmAction === 'cancel'
                  ? 'applications.bind.cancel.confirm.button'
                  : 'applications.unbind.confirm.button'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
