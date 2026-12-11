/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_TITLE: string;
  readonly VITE_FORCE_ASK?: string;
  readonly VITE_FORCE_PRIVATE_SEARCH?: string;
  readonly VITE_WECHAT_MP_ENV?: string;
  readonly VITE_POSTHOG_PROJECT_TOKEN?: string;
  readonly VITE_POSTHOG_HOST?: string;
  // more env variables...
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
