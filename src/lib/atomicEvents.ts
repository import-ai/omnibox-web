import posthog from 'posthog-js';
import { v4 as uuid } from 'uuid';

import { currentClickId } from './buttonInteraction';
import { dialogDefinitions } from './dialogDefinitions';
import { currentProductPage, pageNames } from './pageViews';

/**
 * Atomic events describe a single interaction or client outcome.
 * `parent_event_id` links an event to the one that caused it. Each event only
 * accepts the listed properties and enum values; anything else is dropped
 * before it leaves the browser.
 */
type Rule = 'string' | 'number' | 'boolean' | 'value' | readonly string[];

const schemas = {
  dialog_close: {
    dialog_id: 'string',
    dialog_name: 'string',
    reason: ['button', 'outside', 'escape', 'replaced', 'programmatic'],
  },
  element_display_skipped: {
    target_type: ['dialog', 'notice', 'banner', 'toast'],
    element_id: 'string',
    reason: ['priority', 'frequency', 'dismissed', 'duplicate'],
  },
  element_focused: { element_id: 'string' },
  element_input_started: {
    element_id: 'string',
    input_type: ['type', 'paste', 'delete'],
  },
  element_value_changed: { element_id: 'string', value: 'value' },
  element_validation_failed: {
    element_id: 'string',
    rule: ['empty', 'format', 'mismatch', 'too_long'],
  },
  element_view_ended: {
    element_id: 'string',
    view_id: 'string',
    visible_ms: 'number',
    started_at: 'string',
    ended_at: 'string',
  },
  page_active_ended: {
    segment_id: 'string',
    active_ms: 'number',
    started_at: 'string',
    ended_at: 'string',
    reason: ['hidden', 'blur', 'leave'],
  },
  api_request_ended: {
    http_request_method: ['POST', 'PUT', 'PATCH', 'DELETE'],
    http_route: 'string',
    http_response_status_code: 'number',
    transport: ['http', 'stream'],
    outcome: ['ok', 'error', 'aborted', 'timeout'],
    error_type: 'string',
    duration_ms: 'number',
  },
  external_flow_ended: {
    provider: [
      'apple_iap',
      'alipay',
      'wechat_pay',
      'apple_signin',
      'google_signin',
      'wechat_auth',
      'system_share',
    ],
    outcome: ['ok', 'cancelled', 'failed'],
    error_code: 'string',
  },
  permission_resolved: {
    permission: ['microphone', 'camera', 'photos', 'notifications', 'files'],
    result: ['granted', 'denied', 'blocked'],
    prompted: 'boolean',
  },
  media_capture_ended: {
    media_kind: ['audio', 'photo', 'video', 'file'],
    outcome: ['ok', 'empty', 'failed', 'cancelled'],
    duration_ms: 'number',
    error_code: 'string',
  },
  chat_step: {
    step: [
      'loading',
      'request_sent',
      'request_accepted',
      'stream_connecting',
      'stream_opened',
      'stream_interrupted',
      'thinking_started',
      'tool_started',
      'tool_ended',
      'approval_shown',
      'approval_submitted',
      'final_started',
      'final_ended',
      'turn_ended',
    ],
    occurred_at: 'string',
    chat_id: 'string',
    request_id: 'string',
    turn_id: 'string',
    message_id: 'string',
    tool_call_id: 'string',
    tool_name: 'string',
    trigger: ['send', 'regenerate', 'edit', 'retry', 'approval'],
    is_auto: 'boolean',
    edition: 'string',
    level: 'string',
    outcome: ['success', 'failed', 'cancelled'],
    error_code: 'string',
  },
  chat_send_blocked: {
    action: ['send', 'regenerate', 'edit', 'approval', 'retry'],
    reason: [
      'empty',
      'submitting',
      'generating',
      'recovering',
      'offline',
      'image_unsupported',
      'decision_pending',
      'missing_message',
    ],
    occurred_at: 'string',
    chat_id: 'string',
    message_id: 'string',
  },
} as const satisfies Record<string, Record<string, Rule>>;

export type AtomicEvent = keyof typeof schemas;
type Value<R> = R extends readonly (infer V)[]
  ? V
  : R extends 'number'
    ? number
    : R extends 'boolean'
      ? boolean
      : R extends 'value'
        ? string | boolean
        : string;
export type AtomicProperties<E extends AtomicEvent> = {
  [K in keyof (typeof schemas)[E]]?: Value<(typeof schemas)[E][K]>;
} & {
  page_id?: string;
  page_name?: string;
  /** A skipped dialog may carry the params `dialog_open` would have had. */
  params?: Record<string, string | number | boolean | undefined>;
};

export interface AtomicOptions {
  /** `undefined` claims the current click; `null` records no parent. */
  parentEventId?: string | null;
  /** Deliver immediately with sendBeacon because the page may unload. */
  unload?: boolean;
}

const development = process.env.NODE_ENV !== 'production';

function valid(rule: Rule, value: unknown) {
  if (Array.isArray(rule)) return rule.includes(value as string);
  if (rule === 'number')
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (rule === 'value')
    return typeof value === 'boolean' || typeof value === 'string';
  return typeof value === rule && value !== '';
}

export function atomicProperties<E extends AtomicEvent>(
  event: E,
  properties: AtomicProperties<E>
) {
  const schema: Record<string, Rule> = schemas[event];
  const result: Record<string, unknown> = {};
  const { params, ...rest } = properties;
  const fields: Record<string, unknown> = rest;
  const dialog =
    event === 'element_display_skipped' &&
    fields.target_type === 'dialog' &&
    typeof fields.element_id === 'string'
      ? dialogDefinitions[fields.element_id]
      : undefined;
  if (params && dialog)
    for (const key of dialog.params) {
      const value = params[key];
      if (['string', 'number', 'boolean'].includes(typeof value))
        result[key] = value;
    }
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const rule =
      key === 'page_id' || key === 'page_name' ? 'string' : schema[key];
    if (rule && valid(rule, value)) {
      result[key] = typeof value === 'number' ? Math.round(value) : value;
    } else if (development) {
      console.warn(`Dropped ${event}.${key}`, value);
    }
  }
  if (!result.page_id) {
    const page = currentProductPage();
    if (page) {
      result.page_id = page;
      result.page_name = pageNames[page];
    }
  }
  return result;
}

/** Captures one atomic event and returns its uuid for child events. */
export function captureAtomic<E extends AtomicEvent>(
  event: E,
  properties: AtomicProperties<E>,
  { parentEventId, unload }: AtomicOptions = {}
): string | undefined {
  if (!posthog.__loaded) return;
  try {
    const parent =
      parentEventId === undefined ? currentClickId() : parentEventId;
    return posthog.capture(
      event,
      {
        ...atomicProperties(event, properties),
        ...(parent && { parent_event_id: parent }),
      },
      unload ? { transport: 'sendBeacon', send_instantly: true } : undefined
    )?.uuid;
  } catch (error) {
    console.error(`Unable to capture ${event}`, error);
  }
}

const collections = new Set([
  'namespaces',
  'resources',
  'conversations',
  'shares',
  'users',
  'user',
  'members',
  'groups',
  'tasks',
  'messages',
  'comments',
  'threads',
  'notifications',
  'api-keys',
  'local-devices',
  'local-executions',
  'applications',
  'invitations',
  'attachments',
  'revisions',
]);
const staticSegments = new Set([
  'trash',
  'unread',
  'account',
  'option',
  'phone',
  'email',
  'password',
  'username',
  'me',
  'batch',
  'search',
  'root',
  'children',
  'upload',
  'stream',
  'cancel',
  'clear',
  'read',
]);

/** Returns a low-cardinality route template without IDs or query strings. */
export function httpRoute(url: string) {
  let path = url.split(/[?#]/, 1)[0];
  try {
    path = new URL(path, 'https://omnibox.invalid').pathname;
  } catch {
    // Keep the raw path; it is only reduced below.
  }
  const segments = path
    .replace(/^\/?api\/v\d+(?=\/|$)/, '')
    .split('/')
    .filter(Boolean);
  return (
    '/' +
    segments
      .map((segment, index) => {
        if (staticSegments.has(segment) || collections.has(segment))
          return segment;
        if (
          !/^[a-z]+(?:[_-][a-z]+)*$/.test(segment) ||
          segment.length > 32 ||
          collections.has(segments[index - 1])
        )
          return ':id';
        return segment;
      })
      .join('/')
  );
}

const trackedMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isAtomicRequest(method: string, url: string) {
  return (
    trackedMethods.has(method.toUpperCase()) &&
    !/^\/?(?:api\/v\d+\/)?trace(?:[/?#]|$)/.test(url)
  );
}

let unloadingSince: number | undefined;
if (typeof window !== 'undefined') {
  const markUnloading = () => {
    unloadingSince = Date.now();
  };
  window.addEventListener('beforeunload', markUnloading);
  window.addEventListener('pagehide', markUnloading);
  window.addEventListener('pageshow', () => {
    unloadingSince = undefined;
  });
}

/**
 * Whether the page is being left. A navigation can cancel in-flight requests
 * before `pagehide` fires, so this starts at `beforeunload`. The flag expires
 * in case the navigation turned into a download and the page stayed.
 */
export function isPageUnloading() {
  return unloadingSince !== undefined && Date.now() - unloadingSince < 10_000;
}

export function requestOutcome(error: unknown): {
  outcome: 'error' | 'aborted' | 'timeout';
  error_type: string;
} {
  if (isPageUnloading())
    return { outcome: 'aborted', error_type: 'page_unload' };
  const err = error as { name?: string; code?: string } | undefined;
  if (
    err?.name === 'AbortError' ||
    err?.name === 'CanceledError' ||
    err?.code === 'ERR_CANCELED'
  )
    return { outcome: 'aborted', error_type: 'aborted' };
  if (err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT')
    return { outcome: 'timeout', error_type: 'timeout' };
  const code =
    typeof err?.code === 'string' && /^[A-Z_]{2,40}$/.test(err.code)
      ? err.code.toLowerCase()
      : 'unknown';
  return { outcome: 'error', error_type: code };
}

/**
 * Active time is counted only while a product page is visible and focused.
 * Each uninterrupted stretch becomes one `page_active_ended` segment.
 */
let segment: { id: string; start: number; page: string } | undefined;
let activeInstalled = false;

function endSegment(reason: 'hidden' | 'blur' | 'leave', unload = false) {
  if (!segment) return;
  const ended = Date.now();
  const { id, start, page } = segment;
  segment = undefined;
  captureAtomic(
    'page_active_ended',
    {
      page_id: page,
      page_name: pageNames[page as keyof typeof pageNames],
      segment_id: id,
      active_ms: ended - start,
      started_at: new Date(start).toISOString(),
      ended_at: new Date(ended).toISOString(),
      reason,
    },
    { parentEventId: null, unload }
  );
}

function startSegment() {
  const page = currentProductPage();
  if (
    segment ||
    !page ||
    document.visibilityState !== 'visible' ||
    !document.hasFocus()
  )
    return;
  segment = { id: uuid(), start: Date.now(), page };
}

export function observePageActivity() {
  if (activeInstalled) return;
  activeInstalled = true;
  window.addEventListener('product-view-leaving', () => endSegment('leave'));
  window.addEventListener('product-page-ready', startSegment);
  window.addEventListener('focus', startSegment);
  window.addEventListener('blur', () => endSegment('blur'));
  window.addEventListener('pagehide', () => endSegment('leave', true));
  document.addEventListener('visibilitychange', () =>
    document.visibilityState === 'visible'
      ? startSegment()
      : endSegment('hidden', true)
  );
  startSegment();
}

export function resetPageActivity() {
  segment = undefined;
}
