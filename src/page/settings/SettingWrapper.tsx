import axios from 'axios';
import { X } from 'lucide-react';
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import { Separator } from '@/components/ui/Separator';
import useConfig from '@/hooks/useConfig';
import useUser from '@/hooks/useUser';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';
import DeviceSettings from '@/page/localRuntime/DeviceSettings';
import PeopleForm from '@/page/people';
import TasksManagement from '@/page/settings/tabs/members/tasks';

import { SettingsExtensionsContext } from './settingsExtensionsContext';
import { SettingsSidebar } from './SettingsSidebar';
import { SettingsToastProvider } from './SettingsToastProvider';
import About from './tabs/about';
import { APIKeyForm } from './tabs/account/APIKeyForm';
import { AutoRenewalSection } from './tabs/account/AutoRenewalSection';
import SettingForm from './tabs/account/SettingForm';
import { ApplicationsForm } from './tabs/applications';
import CommonForm from './tabs/basic';
import Contact from './tabs/contact';
import Content from './tabs/content';
import { FeaturePreviewsForm } from './tabs/featurePreviews';
import ProfileForm from './tabs/profile';
import { RemainQuota } from './tabs/quota';

interface SettingWrapperProps {
  open: boolean;
  initialTab?: string;
  namespaceId?: string;
  usageSection?: 'basic' | 'premium' | 'credits';
  autoAction?:
    | {
        type: 'bind';
        appId: string;
      }
    | {
        type: 'bind_phone';
      };
  onClose?: () => void;
}

export default function SettingWrapper({
  open,
  initialTab,
  namespaceId: targetNamespaceId,
  usageSection,
  autoAction,
  onClose,
}: SettingWrapperProps) {
  const params = useParams();
  const { t } = useTranslation();
  const { config } = useConfig();
  const namespaceId = params.namespace_id || '';
  const usageNamespaceId = targetNamespaceId ?? namespaceId;
  const [userIsOwnerOrAdmin, setUserIsOwnerOrAdmin] = useState(false);
  const [userIsOwner, setUserIsOwner] = useState(false);
  const [activeKey, onActiveKey] = useState(initialTab || 'profile');
  const contentRef = useRef<HTMLDivElement>(null);
  const { user } = useUser();
  const extensions = useContext(SettingsExtensionsContext);

  useEffect(() => {
    if (initialTab) {
      onActiveKey(initialTab);
    }
  }, [initialTab]);

  useLayoutEffect(() => {
    if (
      open &&
      activeKey === 'usage' &&
      usageSection === 'premium' &&
      contentRef.current
    ) {
      contentRef.current.scrollTop = 0;
    }
  }, [open, activeKey, usageSection, usageNamespaceId]);

  const items = [
    { value: 'localRuntime', children: <DeviceSettings /> },
    ...extensions.map(({ id, component: Component }) => ({
      value: `extension:${id}`,
      children: (
        <Component
          key={`${id}:${namespaceId}`}
          namespaceId={namespaceId}
          navigate={onActiveKey}
        />
      ),
    })),
    {
      value: 'profile',
      children: <ProfileForm autoAction={autoAction} />,
    },
    {
      value: 'namespace',
      children: (
        <SettingForm
          namespaceId={namespaceId}
          userIsOwner={userIsOwner}
          userIsOwnerOrAdmin={userIsOwnerOrAdmin}
          onClose={onClose}
        />
      ),
    },
    ...(config.commercial
      ? [
          {
            value: 'usage',
            children: (
              <div>
                <div className="flex flex-col gap-2.5">
                  <h3 className="text-base font-semibold text-foreground">
                    {t('namespace.usage')}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {t('quota.description')}
                  </p>
                </div>
                <Separator className="my-6" />
                <RemainQuota
                  namespaceId={usageNamespaceId}
                  focusSection={
                    usageSection === 'premium' ? undefined : usageSection
                  }
                />
                {userIsOwnerOrAdmin && usageNamespaceId === namespaceId && (
                  <>
                    <AutoRenewalSection
                      namespaceId={namespaceId}
                      tier="basic"
                    />
                    <AutoRenewalSection
                      namespaceId={namespaceId}
                      tier="premium"
                    />
                  </>
                )}
              </div>
            ),
          },
        ]
      : []),
    {
      value: 'people',
      children: <PeopleForm canManageMembers={userIsOwnerOrAdmin} />,
    },
    {
      value: 'tasks',
      children: <TasksManagement />,
    },
    {
      value: 'applications',
      children: (
        <ApplicationsForm
          active={open}
          autoAction={autoAction?.type === 'bind' ? autoAction : undefined}
        />
      ),
    },
    {
      value: 'apikey',
      children: <APIKeyForm />,
    },
    {
      value: 'basic',
      children: <CommonForm />,
    },
    {
      value: 'content',
      children: <Content />,
    },
    {
      value: 'featurePreviews',
      children: <FeaturePreviewsForm />,
    },
    {
      value: 'contact',
      children: <Contact />,
    },
    {
      value: 'about',
      children: <About />,
    },
  ];

  useEffect(() => {
    const source = axios.CancelToken.source();
    http
      .get(`/namespaces/${namespaceId}/me`, {
        cancelToken: source.token,
        mute: true,
      })
      .then(res => {
        setUserIsOwner(res.role === 'owner');
        setUserIsOwnerOrAdmin(res.role === 'owner' || res.role === 'admin');
      })
      .catch(() => {
        setUserIsOwner(false);
        setUserIsOwnerOrAdmin(false);
      });
    return () => {
      source.cancel();
    };
  }, [namespaceId]);

  return (
    <SettingsToastProvider>
      <div className="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden rounded-[12px] bg-card lg:flex-row">
        {/* Sidebar */}
        <div className="w-full shrink-0 lg:w-[247px]">
          <SettingsSidebar
            value={activeKey}
            onChange={onActiveKey}
            username={user?.username || ''}
          />
        </div>

        {/* Close button */}
        <button
          onClick={event => {
            trackButtonClick('settings_dialog_close');
            const handleClick = onClose;
            if (typeof handleClick === 'function') {
              (handleClick as (value?: typeof event) => void)(event);
            }
          }}
          className="absolute right-4 top-3.5 z-10 text-foreground opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="size-4" />
          <span className="sr-only">Close</span>
        </button>

        {/* Content area */}
        <div
          ref={contentRef}
          className="min-h-0 min-w-0 flex-1 overflow-auto bg-background px-5 py-4 scrollbar-gutter-stable lg:p-4 lg:pl-10 lg:pt-10 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar]:w-1.5"
        >
          {items.find(item => item.value === activeKey)?.children}
        </div>
      </div>
    </SettingsToastProvider>
  );
}
