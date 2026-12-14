import axios, { AxiosError, CancelTokenSource } from 'axios';
import { t } from 'i18next';
import Cookies from 'js-cookie';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import DeleteIcon from '@/assets/deleteIcon.png';
import Loading from '@/components/loading';
import PageView from '@/components/PageView';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
} from '@/components/ui/Empty';
import { SidebarProvider } from '@/components/ui/Sidebar';
// import useFeaturePreviews from '@/hooks/useFeaturePreviews';
import { PublicShareInfo, ResourceMeta, SharedResource } from '@/interface';
import { http } from '@/lib/request';
import { normalizeResourceMeta } from '@/lib/resourceMeta';
import {
  ChatMode,
  IResTypeContext,
  ToolType,
} from '@/page/chat/chat-input/types';
import { getShareSmartFolderChildNavigationState } from '@/page/share/sidebar/navigation';
import { getSmartFolderSidebarAttrs } from '@/page/sidebar/components/smart-folder';

import { Password } from './Password';
import { ShareChatOnlyProvider } from './ShareChatOnlyContext';
import { ShareLayout } from './ShareLayout';

const SHARE_PASSWORD_COOKIE = 'share-password';

interface ShareContextValue {
  shareInfo: PublicShareInfo | null;
  resource: SharedResource | null;
  selectedResources: IResTypeContext[];
  setSelectedResources: (resources: IResTypeContext[]) => void;
  mode: ChatMode;
  setMode: (mode: ChatMode) => void;
  tools: Array<ToolType>;
  setTools: (tools: Array<ToolType>) => void;
  password: string | null;
  wide: boolean;
  onWide: (wide: boolean) => void;
  notFound: boolean;
  currentResourceId?: string;
}

const ShareContext = createContext<ShareContextValue | null>(null);

export const useShareContext = () => {
  const context = useContext(ShareContext);
  if (!context) {
    throw new Error('useShareContext must be used within SharePage');
  }
  return context;
};

export default function SharePage() {
  const { share_id } = useParams();
  return <ShareContent key={share_id} />;
}

function ShareContent() {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  // TODO: Re-enable feature preview loading when a new preview is available.
  // useFeaturePreviews();
  const [missingResourceId, setMissingResourceId] = useState<string>();
  const [missingShare, setMissingShare] = useState(false);
  const cancelTokenSource = useRef<CancelTokenSource>(null);
  const [shareInfo, setShareInfo] = useState<PublicShareInfo | null>(null);
  const [resource, setResource] = useState<SharedResource | null>(null);
  const [selectedResources, setSelectedResources] = useState<IResTypeContext[]>(
    []
  );
  const [mode, setMode] = useState<ChatMode>(ChatMode.ASK);
  const [tools, setTools] = useState<Array<ToolType>>([
    ToolType.PRIVATE_SEARCH,
  ]);
  const [requirePassword, setRequirePassword] = useState<boolean>(false);
  const [passwordFailed, setPasswordFailed] = useState<boolean>(false);
  const [passwordLoading, setPasswordLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(
    Cookies.get(SHARE_PASSWORD_COOKIE) ?? null
  );
  const [wide, setWide] = useState(false);
  const shareId = params.share_id;
  const currentResourceId = params.resource_id || shareInfo?.resource?.id;
  const isChatActive = location.pathname.includes('/chat');
  const showChat = shareInfo && shareInfo.share_type !== 'doc_only';
  const isChatOnly = shareInfo?.share_type === 'chat_only';

  const handleAddToContext = (
    resource: ResourceMeta,
    type: 'resource' | 'folder'
  ) => {
    const sidebarAttrs = getSmartFolderSidebarAttrs(resource);
    const navigateState =
      sidebarAttrs?.smart_folder_child && resource.parent_id
        ? getShareSmartFolderChildNavigationState(
            resource.parent_id,
            resource.id
          )
        : undefined;

    setSelectedResources(current => {
      const existingIndex = current.findIndex(
        item => item.resource.id === resource.id
      );
      const nextItem: IResTypeContext = {
        type,
        resource: normalizeResourceMeta(resource),
        navigateState,
      };

      if (existingIndex < 0) {
        return [...current, nextItem];
      }

      return current.map((item, index) =>
        index === existingIndex ? nextItem : item
      );
    });
  };

  const handlePassword = (password: string) => {
    setPasswordLoading(true);
    const isSecure = window.location.protocol === 'https:';
    const cookieOptions = { secure: isSecure, sameSite: 'strict' as const };
    Cookies.set(SHARE_PASSWORD_COOKIE, password, {
      path: `/s/${shareId}`,
      ...cookieOptions,
    });
    Cookies.set(SHARE_PASSWORD_COOKIE, password, {
      path: `/api/v1/shares/${shareId}`,
      ...cookieOptions,
    });
    setPassword(password);
    if (cancelTokenSource.current) {
      cancelTokenSource.current.cancel('Canceled due to new request.');
    }
    cancelTokenSource.current = axios.CancelToken.source();
    http
      .get(`/shares/${shareId}`, {
        cancelToken: cancelTokenSource.current.token,
      })
      .then(data => {
        setPasswordLoading(false);
        setRequirePassword(false);
        setShareInfo(data);
      })
      .catch(err => {
        setPasswordLoading(false);
        if (err && err.status && err.status === 403) {
          setPasswordFailed(true);
        }
      });
  };

  // Get share info
  useEffect(() => {
    setShareInfo(null);
    setErrorMessage(null);
    const source = axios.CancelToken.source();
    http
      .get(`/shares/${shareId}`, {
        cancelToken: source.token,
        mute: true,
      })
      .then(data => {
        setShareInfo(data);
      })
      .catch((err: AxiosError) => {
        if (axios.isCancel(err)) return;
        const status = err.response?.status;
        const message = (err.response?.data as { message?: string })?.message;
        if (status === 401) {
          // Redirect to login page
          const currentUrl = encodeURIComponent(window.location.pathname);
          navigate(`/user/login?redirect=${currentUrl}`);
        } else if (status === 403) {
          setRequirePassword(true);
        } else if (status === 404) {
          setMissingShare(true);
          setErrorMessage(message || t('request.unknown_error'));
        } else if (message) {
          setErrorMessage(message);
        } else {
          setErrorMessage(t('request.unknown_error'));
        }
      });
    return () => source.cancel();
  }, [shareId]);

  // A chat-only share serves no resource pages, so every entry lands on chat.
  useEffect(() => {
    if (!isChatOnly || isChatActive) {
      return;
    }
    navigate(`/s/${shareId}/chat`, { replace: true });
  }, [isChatOnly, isChatActive, shareId, navigate]);

  // Get resource info
  useEffect(() => {
    setResource(null);
    setMissingResourceId(undefined);
    if (!shareInfo || !currentResourceId || isChatOnly) {
      return;
    }
    const source = axios.CancelToken.source();
    http
      .get(`/shares/${shareId}/resources/${currentResourceId}`, {
        cancelToken: source.token,
        mute: true,
      })
      .then(data => {
        setMissingResourceId(undefined);
        setResource(data);
      })
      .catch((err: AxiosError) => {
        if (axios.isCancel(err)) return;
        const status = err.response?.status;
        if (status === 401) {
          // Redirect to login page
          const currentUrl = encodeURIComponent(window.location.pathname);
          navigate(`/user/login?redirect=${currentUrl}`);
        } else if (status === 403) {
          setRequirePassword(true);
        } else if (status === 404) {
          setMissingResourceId(currentResourceId);
        }
      });
    return () => source.cancel();
  }, [shareInfo, currentResourceId, shareId, navigate, isChatOnly]);

  if (requirePassword) {
    return (
      <div className="flex justify-center p-10">
        <PageView page="share_password_page" />
        <div className="flex flex-col gap-4 w-[400px]">
          <span className="text-sm">
            {t('shared_resources.password_required')}
          </span>
          <Password
            passwordFailed={passwordFailed}
            loading={passwordLoading}
            onPassword={handlePassword}
          />
        </div>
      </div>
    );
  }
  if (errorMessage) {
    return (
      <Empty className="h-full bg-background">
        {missingShare && (
          <PageView
            page="resource_not_found_page"
            resourceId={params.resource_id}
          />
        )}
        <EmptyHeader>
          <EmptyMedia>
            <img
              src={DeleteIcon}
              alt="error"
              className="size-[clamp(120px,18vw,200px)]"
            />
          </EmptyMedia>
          <EmptyDescription>{errorMessage}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  if (shareInfo) {
    // Chat-only keeps the sidebar for its chat entry, but drops the tree.
    const showSidebar =
      isChatOnly || ((shareInfo.all_resources || showChat) ?? true);
    return (
      <ShareContext.Provider
        value={{
          shareInfo,
          resource: resource?.id === currentResourceId ? resource : null,
          currentResourceId,
          notFound:
            !!missingResourceId && missingResourceId === currentResourceId,
          selectedResources,
          setSelectedResources,
          mode,
          setMode,
          tools,
          setTools,
          password,
          wide,
          onWide: setWide,
        }}
      >
        <ShareChatOnlyProvider chatOnly={isChatOnly}>
          <SidebarProvider className="min-h-0 max-h-full">
            <ShareLayout
              shareInfo={shareInfo}
              isChatActive={isChatActive}
              showChat={showChat}
              currentResourceId={currentResourceId}
              currentResourcePath={resource?.path}
              handleAddToContext={handleAddToContext}
              resource={resource}
              wide={wide}
              onWide={setWide}
              showSidebar={showSidebar}
              chatOnly={isChatOnly}
            />
          </SidebarProvider>
        </ShareChatOnlyProvider>
      </ShareContext.Provider>
    );
  }
  return <Loading />;
}
