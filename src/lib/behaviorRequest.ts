import { behaviorDay, type BehaviorProps } from './behaviorEngine';
import { type ActionIdentity, inMigrationGroup } from './behaviorMigration';

export type RequestActionType =
  | 'resource_add'
  | 'resource_edit'
  | 'ai_conversation'
  | 'annotation_comment'
  | 'document_comment';
type Headers = Record<string, string>;
let scope = () => '';
let markEditorInput: ((resourceId: string) => void) | undefined;
const uploads = new Map<string, { scope: string; headers: Headers }>();
const edits = new Map<
  string,
  { scope: string; headers: Headers; paired: boolean }
>();
const actions = new Map<string, BehaviorCorrelation>();
const comments = new Map<
  string,
  { scope: string; day: number; headers: Headers }
>();
let begin:
  | ((
      type: RequestActionType,
      props: BehaviorProps,
      action?: ActionIdentity
    ) => Record<string, string>)
  | undefined;
export function registerBehaviorRequestStarter(
  start: typeof begin,
  identity: () => string,
  onEditorInput?: (resourceId: string) => void
) {
  begin = start;
  scope = identity;
  markEditorInput = onEditorInput;
}
function bounded<T>(map: Map<string, T>, key: string, value: T) {
  map.delete(key);
  map.set(key, value);
  if (map.size > 100) map.delete(map.keys().next().value!);
}
function editScope() {
  return scope() + ':' + behaviorDay(Date.now());
}

function currentEdit(resourceId: string) {
  const edit = edits.get(resourceId);
  return edit?.scope === editScope() ? edit : undefined;
}

// Legacy saves reuse one input per resource and day. Only the first draft
// can claim it. Subsequent PostHog attempts still count independently.
export function claimEditorAction(resourceId: string) {
  if (!inMigrationGroup()) return;
  const edit = currentEdit(resourceId);
  if (!edit?.headers['x-omnibox-action-id']) return;
  if (edit.paired) return { pairing_excluded: true };
  edit.paired = true;
  return {
    action: {
      action_id: edit.headers['x-omnibox-action-id'],
      action_started_at: edit.headers['x-omnibox-action-started-at'],
    },
  };
}

function startRequest(
  type: RequestActionType,
  props: BehaviorProps,
  action?: ActionIdentity
) {
  if (!begin) return {};
  // An open draft can span midnight. Keep the legacy daily boundary without
  // counting the continuation as a second PostHog editing attempt.
  if (
    type === 'resource_edit' &&
    action &&
    behaviorDay(Date.parse(action.action_started_at)) !==
      behaviorDay(Date.now())
  ) {
    action = undefined;
    props = { ...props, pairing_excluded: true };
  }
  const previous = action && actions.get(action.action_id);
  if (previous?.scope === scope()) return previous.headers;
  const headers = begin(type, props, action);
  if (headers['x-omnibox-action-id'])
    bounded(actions, headers['x-omnibox-action-id'], {
      scope: scope(),
      headers,
    });
  return headers;
}

export function beginEditorInput(resourceId: string, action?: ActionIdentity) {
  markEditorInput?.(resourceId);
  if (currentEdit(resourceId)) return;
  const headers = startRequest(
    'resource_edit',
    { resource_id: resourceId },
    action
  );
  bounded(edits, resourceId, { scope: editScope(), headers, paired: !!action });
}
export function beginCommentActivation(
  resourceId: string,
  type: 'annotation_comment' | 'document_comment'
) {
  const headers = begin?.(type, { resource_id: resourceId }) || {};
  bounded(comments, resourceId + ':' + type, {
    scope: scope(),
    day: Math.floor((Date.now() + 28_800_000) / 86_400_000),
    headers,
  });
}
export function rememberBehaviorUpload(
  url: string,
  headers: Headers,
  data: unknown
) {
  const id = (data as { id?: string })?.id;
  const action = headers['x-omnibox-action-id'];
  if (
    url.split('?')[0].endsWith('/resources/files') &&
    id &&
    action &&
    actions.get(action)?.scope === scope()
  )
    bounded(uploads, id, {
      scope: scope(),
      headers: Object.fromEntries(
        Object.entries(headers).filter(([key]) =>
          key.startsWith('x-omnibox-action-')
        )
      ),
    });
}

/**
 * Matches only explicit product writes; background synchronization has no
 * registered starter. The route rules are mirrored from
 * omnibox-backend/src/behavior/behavior-request.ts (and the RN classifier);
 * keep them in sync.
 */
export function behaviorRequestKind(
  method: string,
  url: string,
  body?: unknown
): RequestActionType | undefined {
  const path = url
    .replace(/^https?:\/\/[^/]+/, '')
    .replace(/^\/api\/v1/, '')
    .split('?')[0];
  const data =
    body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const verb = method.toUpperCase();
  if (
    verb === 'POST' &&
    /^\/namespaces\/[^/]+\/wizard\/collect\/url$/.test(path)
  )
    return 'resource_add';
  if (
    verb === 'POST' &&
    /^\/namespaces\/[^/]+\/resources(?:\/batch-folder|\/files)?$/.test(path)
  )
    return 'resource_add';
  if (
    verb === 'POST' &&
    /^\/namespaces\/[^/]+\/(smart-folders|rss-folders)$/.test(path)
  )
    return 'resource_add';
  if (
    verb === 'PATCH' &&
    /^\/namespaces\/[^/]+\/resources\/[^/]+$/.test(path) &&
    ['name', 'content'].some(key => key in data)
  )
    return 'resource_edit';
  if (
    verb === 'POST' &&
    (/\/wizard\/(ask|chat)$/.test(path) ||
      /^\/namespaces\/[^/]+\/wizard\/conversations\/[^/]+\/messages$/.test(
        path
      ))
  )
    return 'ai_conversation';
  if (
    verb === 'POST' &&
    /^\/namespaces\/[^/]+\/resources\/[^/]+\/comment-threads$/.test(path)
  )
    return data.type === 'document' ? 'document_comment' : 'annotation_comment';
  if (
    verb === 'POST' &&
    /^\/namespaces\/[^/]+\/resources\/[^/]+\/comment-threads\/[^/]+\/comments$/.test(
      path
    )
  )
    return 'annotation_comment';
  return undefined;
}
export function behaviorRequestHeaders(
  method: string,
  url: string,
  body?: unknown,
  action?: ActionIdentity
) {
  const type = behaviorRequestKind(method, url, body);
  if (!type || !begin) return {};
  const data =
    body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  const upload =
    typeof data.file_id === 'string' ? uploads.get(data.file_id) : undefined;
  if (upload?.scope === scope()) return upload.headers;
  const commentResource = url.match(/\/resources\/([^/]+)\/comment-threads/);
  const comment = commentResource
    ? comments.get(commentResource[1] + ':' + type)
    : undefined;
  if (commentResource) {
    comments.delete(commentResource[1] + ':' + type);
    if (
      comment?.scope === scope() &&
      comment.day === Math.floor((Date.now() + 28_800_000) / 86_400_000)
    )
      return comment.headers;
  }
  const resourceId = url.split('?')[0].split('/').pop() || '';
  const edit = type === 'resource_edit' ? currentEdit(resourceId) : undefined;
  if (edit) return edit.headers;
  // The request classifier includes tool approvals and automatic RSS items.
  // Neither is a user-initiated PostHog action.
  const decisions = (data.tool_call as { decisions?: unknown })?.decisions;
  const legacyOnly =
    (type === 'ai_conversation' &&
      ((Array.isArray(decisions) && decisions.length > 0) ||
        (typeof data.query === 'string' && !data.query.trim()))) ||
    (type === 'resource_add' && data.resourceType === 'rss_item');
  return startRequest(
    type,
    legacyOnly ? { pairing_excluded: true } : {},
    action
  );
}

export interface BehaviorCorrelation {
  scope: string;
  headers: Record<string, string>;
}

/** Freeze the action headers of a request that may be retried later. */
export function captureBehaviorCorrelation(
  url: string,
  action?: ActionIdentity
): BehaviorCorrelation {
  return {
    scope: scope(),
    headers: behaviorRequestHeaders('POST', url, undefined, action),
  };
}

/** Reuse the frozen headers; another account or a missing id is untracked. */
export function restoreBehaviorHeaders(
  value?: BehaviorCorrelation
): Record<string, string> {
  return value?.scope === scope() && value.headers['x-omnibox-action-id']
    ? value.headers
    : { 'x-omnibox-action-id': 'untracked' };
}
