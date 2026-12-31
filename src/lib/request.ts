import type {
  AxiosError,
  AxiosInstance,
  AxiosRequestConfig,
  AxiosResponse,
} from 'axios';
import axios from 'axios';
import i18next from 'i18next';
import { isUndefined } from 'lodash-es';
import { toast } from 'sonner';

import { API_BASE_URL } from '@/const';
import {
  isMiniProgramAuthPath,
  isOnboardingAuthPath,
} from '@/layout/authStorage';
import {
  behaviorRequestHeaders,
  rememberBehaviorUpload,
} from '@/lib/behaviorRequest';
import { detectBrowserLanguage } from '@/lib/detectLanguage';
import { removeGlobalCredential } from '@/page/user/util';

import {
  captureAtomic,
  httpRoute,
  isAtomicRequest,
  isPageUnloading,
  requestOutcome,
} from './atomicEvents';
import { failAction } from './businessEvents';
import { currentClickId } from './buttonInteraction';
import { reconcileChatHistory } from './chatBusinessEvents';
import { guarded } from './chatSteps';
import { POSTHOG_EVENT_HEADER, posthogEventHeaders } from './posthogEvent';
import { rememberRequestError } from './requestErrorEvent';
import { resourceWrite } from './resourceBusinessEvents';

export interface RequestConfig extends AxiosRequestConfig {
  // Explicitly carry the original activation across awaits and retries.
  posthogEventId?: string;
  traceScopeValid?: () => boolean;
  // Whether to show error messages, default is true
  mute?: boolean;
  // Leave the response handling to the caller. Used by background session
  // checks that must not redirect a public page to the login screen.
  skipAuthRedirect?: boolean;
  // Suppress the global error toast only for these response error codes,
  // letting all other errors fall through to the global handler.
  muteCodes?: string[];
  // Suppress the global error toast when this returns true, for errors the
  // caller reports itself and that carry no distinguishing code.
  muteWhen?: (error: AxiosError) => boolean;
}

type AtomicRequest = {
  method: string;
  route: string;
  start: number;
  parent?: string;
};
const atomicRequests = new WeakMap<object, AtomicRequest>();

function endAtomicRequest(
  config: object | undefined,
  status: number | undefined,
  error?: unknown
) {
  const started = config && atomicRequests.get(config);
  if (!started) return;
  atomicRequests.delete(config);
  const id = captureAtomic(
    'api_request_ended',
    {
      http_request_method: started.method as 'POST',
      http_route: started.route,
      http_response_status_code: status,
      transport: 'http',
      ...(error === undefined
        ? { outcome: 'ok' as const }
        : status
          ? { outcome: 'error' as const, error_type: `http_${status}` }
          : requestOutcome(error)),
      duration_ms: performance.now() - started.start,
    },
    { parentEventId: started.parent ?? null, unload: isPageUnloading() }
  );
  rememberRequestError(error, id);
}

const pendingWrites = new WeakMap<
  object,
  NonNullable<ReturnType<typeof resourceWrite>>
>();

const request: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'X-Chat-Filter-Codes': '1',
    'X-Client-Platform': 'web',
  },
});

window.addEventListener('unhandledrejection', event => {
  if (axios.isCancel(event.reason)) {
    event.preventDefault();
  }
});

function assertTraceScope(config?: RequestConfig) {
  if (config?.traceScopeValid?.() === false) {
    throw new axios.CanceledError('Trace scope changed');
  }
}

request.interceptors.request.use(
  config => {
    assertTraceScope(config);
    // Axios has normalized the header names and merged per-request overrides.
    const url = config.url ?? '';
    const external =
      config.baseURL !== API_BASE_URL ||
      /^(?:[a-z][\w+.-]*:|[\\/]{2})/i.test(url.trimStart());
    if (external || /^\/?trace(?:[/?#]|$)/.test(url)) {
      config.headers.delete(POSTHOG_EVENT_HEADER);
    }
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    const lang = localStorage.getItem('i18nextLng') || detectBrowserLanguage();
    if (lang) {
      config.headers['X-Lang'] = lang;
    }
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone) {
      config.headers['X-Timezone'] = timeZone;
    }
    config.headers['From'] = 'web';
    if (!config.headers['x-omnibox-action-id']) {
      const payload =
        typeof config.data === 'string'
          ? (() => {
              try {
                return JSON.parse(config.data);
              } catch {
                return undefined;
              }
            })()
          : config.data;
      Object.assign(
        config.headers,
        behaviorRequestHeaders(
          config.method || 'GET',
          config.url || '',
          payload
        )
      );
    }

    if (!config.headers['Content-Type']) {
      config.headers['Content-Type'] = 'application/json';
    }
    const write = resourceWrite(
      (config.method ?? 'get').toUpperCase(),
      config.url ?? '',
      config.data
    );
    if (write) pendingWrites.set(config, write);
    const method = (config.method ?? 'get').toUpperCase();
    if (!external && isAtomicRequest(method, url)) {
      const parent = config.headers.get(POSTHOG_EVENT_HEADER);
      atomicRequests.set(config, {
        method,
        route: httpRoute(url),
        start: performance.now(),
        parent: typeof parent === 'string' ? parent : undefined,
      });
    }
    return config;
  },
  error => {
    return Promise.reject(error);
  }
);

function handleTokenError(redirect: boolean, config: RequestConfig) {
  // Another tab may have signed in again, even as the same user.
  const token = localStorage.getItem('token');
  if (token && config.headers?.Authorization !== `Bearer ${token}`) return;
  const returnTo = window.location.href;
  const preserveRedirect =
    redirect ||
    ['/oauth/authorize', '/agent/authorize'].includes(window.location.pathname);
  const target = preserveRedirect
    ? `/user/login?redirect=${encodeURIComponent(returnTo)}`
    : '/user/login';
  removeGlobalCredential();
  setTimeout(() => {
    const pathname = window.location.pathname;
    if (!isMiniProgramAuthPath(pathname) && !isOnboardingAuthPath(pathname)) {
      window.location.href = target;
    }
  }, 1000);
}

request.interceptors.response.use(
  (response: AxiosResponse) => {
    assertTraceScope(response.config);
    const history =
      response.config.method === 'get' &&
      /^\/(?:namespaces|shares)\/[^/]+\/conversations\/([^/]+)\/messages$/.exec(
        response.config.url ?? ''
      );
    if (history) guarded(() => reconcileChatHistory(history[1], response.data));
    endAtomicRequest(response.config, response.status);
    pendingWrites.get(response.config)?.success(response.data);
    rememberBehaviorUpload(
      response.config.url || '',
      response.config.headers as Record<string, string>,
      response.data
    );
    return response.data;
  },
  (error: AxiosError) => {
    assertTraceScope(error.config ?? error.response?.config);
    endAtomicRequest(
      error.config,
      axios.isCancel(error)
        ? undefined
        : (error.response?.status ?? error.status),
      error
    );
    const write = error.config && pendingWrites.get(error.config);
    if (write) failAction(write.finish, error);
    if (axios.isCancel(error)) {
      return Promise.reject(error);
    }
    const err = error as AxiosError;
    if (
      (err.response?.status ?? err.status) === 401 &&
      isMiniProgramAuthPath(window.location.pathname)
    ) {
      return Promise.reject(error);
    }
    const config = (err.config ?? err.response?.config ?? {}) as RequestConfig;
    const skipAuthRedirect = config.skipAuthRedirect === true;
    // @ts-ignore
    const errorCode: string = (err.response?.data?.code || '').toLowerCase();
    const mutedByCode = (config.muteCodes || []).some(
      code => code.toLowerCase() === errorCode
    );
    const mutedByPredicate = config.muteWhen?.(err) ?? false;
    if (
      (isUndefined(config.mute) || !config.mute) &&
      !mutedByCode &&
      !mutedByPredicate
    ) {
      let errorMessage = i18next.t('request.failed');
      if (errorCode === 'user_not_owner_or_admin') {
        errorMessage = i18next.t('permission.invite_owner_or_admin_required');
      } else if (
        err.response &&
        err.response.data &&
        // @ts-ignore
        err.response.data.message
      ) {
        // @ts-ignore
        errorMessage = err.response.data.message;
      } else if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
        errorMessage = i18next.t('request.timeout');
      } else if (err.code === 'ERR_NETWORK') {
        errorMessage = i18next.t('request.network_error');
      } else {
        switch (err.status) {
          case 400:
            errorMessage = i18next.t('request.bad_request');
            break;
          case 401:
            errorMessage = i18next.t('request.unauthorized');
            break;
          case 403:
            errorMessage = i18next.t('request.forbidden');
            break;
          case 404:
            errorMessage = i18next.t('request.not_found');
            break;
          case 500:
            errorMessage = i18next.t('request.internal_server_error');
            break;
          default:
            errorMessage = i18next.t('request.unknown_error');
        }
      }
      if (
        err.status === 401 &&
        !skipAuthRedirect &&
        !isOnboardingAuthPath(window.location.pathname)
      ) {
        handleTokenError(false, config);
      }
      toast.error(errorMessage, { position: 'bottom-right' });
    }
    if (!skipAuthRedirect) {
      if (errorCode === 'token_expired') {
        handleTokenError(true, config);
      } else if (errorCode === 'invalid_token') {
        handleTokenError(false, config);
      }
    }
    return Promise.reject(error);
  }
);

function withPostHogEvent(config?: RequestConfig) {
  if (config?.headers?.[POSTHOG_EVENT_HEADER]) return config;
  // Explicit undefined means that this operation did not produce an event.
  const headers = posthogEventHeaders(
    config && 'posthogEventId' in config
      ? config.posthogEventId
      : currentClickId()
  );
  return headers
    ? { ...config, headers: { ...config?.headers, ...headers } }
    : config;
}

// Encapsulated request methods
export const http = {
  get: <T = any>(url: string, config?: RequestConfig): Promise<any> => {
    return request.get<T>(url, withPostHogEvent(config));
  },
  post: <T = any>(
    url: string,
    data?: any,
    config?: RequestConfig
  ): Promise<any> => {
    return request.post<T>(url, data, withPostHogEvent(config));
  },
  put: <T = any>(
    url: string,
    data?: any,
    config?: RequestConfig
  ): Promise<any> => {
    return request.put<T>(url, data, withPostHogEvent(config));
  },
  patch: <T = any>(
    url: string,
    data?: any,
    config?: RequestConfig
  ): Promise<any> => {
    return request.patch<T>(url, data, withPostHogEvent(config));
  },
  delete: <T = any>(url: string, config?: RequestConfig): Promise<any> => {
    return request.delete<T>(url, withPostHogEvent(config));
  },
};

export default request;
