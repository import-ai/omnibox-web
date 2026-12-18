import { type ActionIdentity, behaviorUser } from './behaviorMigration';
import { beginEditorInput, claimEditorAction } from './behaviorRequest';
import {
  beginBusinessAction,
  failAction,
  type FinishAction,
} from './businessEvents';

type CommentKind = 'document' | 'annotation';
const drafts = new Map<string, FinishAction>();
function draftKey(id: string, kind: string, thread?: string) {
  return JSON.stringify([behaviorUser(), id, kind, thread]);
}
export function recordEditorInput(id: string) {
  beginEditorInput(id, drafts.get(draftKey(id, 'edit'))?.action);
}

export function startResourceDraft(
  id: string,
  kind: 'edit' | 'folder_config' | CommentKind,
  thread?: string
) {
  const key = draftKey(id, kind === 'folder_config' ? 'edit' : kind, thread);
  let finish = drafts.get(key);
  if (!finish) {
    const edit = kind === 'edit' ? claimEditorAction(id) : undefined;
    finish =
      kind === 'edit' || kind === 'folder_config'
        ? beginBusinessAction(
            'resource_edit',
            {
              resource_id: id,
              pairing_excluded:
                kind === 'folder_config' || edit?.pairing_excluded,
            },
            edit?.action
          )
        : beginBusinessAction('comment', {
            resource_id: id,
            comment_type: kind,
            thread_id: thread,
          });
    drafts.set(key, finish);
  }
  return finish;
}
export function forgetResourceDraft(
  id: string,
  kind: 'edit' | CommentKind,
  thread?: string
) {
  drafts.delete(draftKey(id, kind, thread));
}
export function discardResourceDraft(
  id: string,
  kind: 'edit' | CommentKind,
  thread?: string
) {
  const key = draftKey(id, kind, thread);
  drafts.get(key)?.('cancelled');
  drafts.delete(key);
}
function submitDraft(id: string, kind: 'edit' | CommentKind, thread?: string) {
  const finish = startResourceDraft(id, kind, thread);
  drafts.delete(draftKey(id, kind, thread));
  return finish;
}
type WriteResponse = {
  id?: string;
  resource_id?: string;
  resourceId?: string;
  resource?: { id: string };
  thread?: { id: string; comments?: { id: string }[] };
  comments?: { id: string }[];
};

export function resourceWrite(
  method: string,
  url: string,
  payload?: Record<string, unknown>
) {
  const parts = /^\/(namespaces|shares)\/[^/]+\/(.+)$/.exec(url.split('?')[0]);
  if (!parts) return;
  const path = parts[2],
    data = payload && typeof payload === 'object' ? payload : {};
  const configEdit = /^(?:smart|rss)-folders\/([^/]+)\/config$/.exec(path);
  const edit =
    /^resources\/([^/]+)$/.exec(path) ??
    (configEdit && drafts.has(draftKey(configEdit[1], 'edit'))
      ? configEdit
      : null);
  const comments =
    /^resources\/([^/]+)\/comment-threads(?:\/([^/]+)\/comments)?$/.exec(path);
  if (method === 'PATCH' && edit && ('content' in data || 'name' in data)) {
    const finish = submitDraft(edit[1], 'edit');
    return { finish, success: () => finish('success') };
  }
  if (method !== 'POST') return;
  if (comments) {
    const [, id, threadId] = comments;
    const finish = submitDraft(
      id,
      data.type === 'document' ? 'document' : 'annotation',
      threadId
    );
    return {
      finish,
      success: (res: WriteResponse) => {
        const thread = res?.thread ?? res;
        const comment_id = thread?.comments?.at(-1)?.id;
        if (comment_id) finish('success', { comment_id, thread_id: thread.id });
      },
    };
  }
  if (parts[1] !== 'namespaces' || data.file_id) return;
  const types: Record<string, string> = {
    'smart-folders': 'smart_folder',
    'rss-folders': 'rss_folder',
    'wizard/collect/url': 'link',
    'resources/batch-folder': 'folder',
  };
  const resource_type = path === 'resources' ? data.resourceType : types[path];
  if (typeof resource_type !== 'string' || resource_type === 'rss_item') return;
  const entry =
    path === 'resources/batch-folder'
      ? 'batch_folder'
      : resource_type === 'doc'
        ? 'create_file'
        : resource_type === 'link'
          ? 'add_link'
          : 'create_' + resource_type;
  const finish = beginBusinessAction('resource_add', { resource_type, entry });
  return {
    finish,
    success: (res: WriteResponse) => {
      const resource_id =
        res?.resource?.id ?? res?.resource_id ?? res?.resourceId ?? res?.id;
      if (resource_id) finish('success', { resource_id });
      // A completed batch with no created folder is a terminal rejection.
      else if (path === 'resources/batch-folder') finish('failed');
    },
  };
}

export async function trackFileAddition<T extends { id: string }>(
  upload: (action?: ActionIdentity) => Promise<T>
) {
  const finish = beginBusinessAction('resource_add', {
    resource_type: 'file',
    entry: 'upload_file',
  });
  try {
    const result = await upload(finish.action);
    finish('success', { resource_id: result.id });
    return result;
  } catch (error) {
    failAction(finish, error);
    throw error;
  }
}
