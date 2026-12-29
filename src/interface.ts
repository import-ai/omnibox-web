import { t } from 'i18next';

import type { ColorThemeName } from '@/lib/colorThemes';
import type { FontName } from '@/lib/fonts';

export interface IBase {
  created_at?: string;
  updated_at?: string;
  deleted_at?: string;
}

export interface Theme {
  colorTheme?: ColorThemeName;
  font?: FontName;
  skin: 'system' | 'dark' | 'light';
  content: 'light' | 'dark';
  code: 'github' | 'github-dark';
}

export type Permission =
  'no_access' | 'can_view' | 'can_comment' | 'can_edit' | 'full_access';

export interface User extends IBase {
  id: string;
  email: string;
  username: string;
  phone?: string;
  password?: string;
  password_repeat?: string;
}

export interface UserBinding extends IBase {
  id: number;
  user_id: string;
  login_type: string;
  login_id: string;
  email?: string;
  metadata?: {
    sub?: string;
    name?: string;
    email?: string;
    picture?: string;
    given_name?: string;
    family_name?: string;
    email_verified?: boolean;
    nickname?: string; // WeChat nickname
  };
}

export enum NamespaceTier {
  BASIC = 'basic',
  PREMIUM = 'premium',
}

export interface BasicSubscription {
  purchased: boolean;
  expires_at: string | null;
}

export interface PremiumSubscription {
  expires_at: string;
}

export interface Namespace extends IBase {
  id: string;
  name: string;
  collaborators?: string[];
  owner_id?: string[];
  root_resource_id?: string;
  tier?: NamespaceTier;
  basic?: BasicSubscription | null;
  premium?: PremiumSubscription | null;
  is_owner?: boolean;
  expired?: boolean;
}

export interface Tag extends IBase {
  id: string;
  name: string;
}

export interface TagDto {
  id: string;
  name: string;
}

export type SpaceType = 'private' | 'teamspace';

export interface ResourceContributor {
  label: string;
  initial: string;
  tone: string;
  interactive: boolean;
  user_id?: string;
}
export type ResourceType =
  | 'doc'
  | 'file'
  | 'link'
  | 'folder'
  | 'smart_folder'
  | 'rss_folder'
  | 'rss_item';

export interface PathItem {
  id: string;
  name: string;
}

export interface SharedResource extends ResourceMeta {
  mention_display_names?: Record<string, string>;
  content: string;
  attrs?: Record<string, any>;
  tags?: TagDto[];
  path?: PathItem[];
}

export type ResourceCommentAnchorStatus = 'active' | 'orphaned';

export interface ResourceCommentAuthor {
  id: string | null;
  username: string | null;
  display_name?: string | null;
}

export interface ResourceCommentAttachment {
  id: string;
  url: string;
  name: string;
  mimetype: string;
  size: number;
}

export interface ResourceComment {
  id: string;
  content: string;
  author: ResourceCommentAuthor;
  attachments?: ResourceCommentAttachment[];
  created_at: string;
  updated_at: string;
}

interface ResourceCommentThreadBase {
  mention_display_names?: Record<string, string>;
  id: string;
  quoted_text: string;
  resolved: boolean;
  creator: ResourceCommentAuthor;
  comments: ResourceComment[];
  created_at: string;
  updated_at: string;
}

export interface ResourceInlineCommentThread extends ResourceCommentThreadBase {
  // Older inline responses and fixtures omit the discriminator.
  type?: 'inline';
  anchor: {
    from: number;
    to: number;
    prefix: string;
    suffix: string;
    content_hash: string;
    status: ResourceCommentAnchorStatus;
  };
}

export interface ResourceDocumentCommentThread extends ResourceCommentThreadBase {
  type: 'document';
  anchor: null;
}

export type ResourceCommentThread =
  ResourceInlineCommentThread | ResourceDocumentCommentThread;

export interface Resource extends IBase {
  id: string;
  current_permission?: Permission;

  has_children: boolean;

  resource_type: ResourceType;
  space_type: SpaceType;
  owner_scope?: 'private' | 'teamspace';

  /**
   * Backend-derived: the resource's content and placement are managed by the
   * system (e.g. rss items), so edit / rename / move / delete / duplicate and
   * drag affordances must be hidden.
   */
  read_only?: boolean;

  parent_id: string;

  name?: string;
  content?: string;
  content_hash?: string;
  attachment_imports_enabled?: boolean;
  mention_display_names?: Record<string, string>;
  comment_threads?: ResourceCommentThread[];

  tags?: TagDto[];
  attrs?: Record<string, any>;

  global_permission?: Permission;

  path?: PathItem[];
  manual_sort_initialized_at?: string | null;
  creator?: ResourceContributor | null;
  collaborators?: ResourceContributor[];
}

export interface IResourceData extends Resource {
  children: Array<IResourceData>;
}

export type Role = 'owner' | 'admin' | 'member';

export interface Member {
  joined_at?: string;
  id: string;
  user_id: string;
  username: string;
  email: string | null;
  nickname?: string | null;
  note?: string | null;
  role: Role;
  permission: Permission;
}

export interface NamespaceMember extends IBase {
  id: number;
  role: Role;
  namespace: Namespace;
  user: User;
  rootResource: Resource;
}

export interface Group extends IBase {
  id: string;
  title: string;
  invitation_id?: string;
}

export interface UserPermission extends IBase {
  id: number;
  permission: Permission;
  role?: Role;
  namespace?: Namespace;
  resource?: Resource;
  user?: User;
}

export interface GroupPermission extends IBase {
  permission: Permission;
  group: Group;
}

export interface Invitation {
  id: string;
  namespace_role: Role;
  root_permission: Permission;
  group?: Group;
}

export enum APIKeyPermissionType {
  CREATE = 'create',
  READ = 'read',
  UPDATE = 'update',
  DELETE = 'delete',
}

export enum APIKeyPermissionTarget {
  RESOURCES = 'resources',
  CHAT = 'chat',
  TAGS = 'tags',
  SEARCH = 'search',
}

export interface APIKeyPermission {
  target: APIKeyPermissionTarget | (string & {});
  permissions: (APIKeyPermissionType | (string & {}))[];
}

export interface APIKeyAttrs {
  resource_scope?: 'resource' | 'personal_and_team';
  default_save_resource_id?: string;
  related_app_id?: string;
  note?: string;
  root_resource_id: string;
  permissions: APIKeyPermission[];
}

export interface APIKey extends IBase {
  id: string;
  value: string;
  user_id: string;
  namespace_id: string;
  attrs: APIKeyAttrs;
}

export interface CreateAPIKeyDto {
  user_id: string;
  namespace_id: string;
  attrs?: APIKeyAttrs;
}

export interface UpdateAPIKeyDto {
  attrs?: APIKeyAttrs;
}

export type ShareType = 'doc_only' | 'chat_only' | 'all';

export function shareTypeToString(type: ShareType): string {
  switch (type) {
    case 'doc_only':
      return t('share.share.share_type.doc_only');
    case 'chat_only':
      return t('share.share.share_type.chat_only');
    case 'all':
      return t('share.share.share_type.all');
    default:
      return '';
  }
}

export interface ShareInfo {
  id: string;
  enabled: boolean;
  resource_id: string;
  all_resources: boolean;
  require_login: boolean;
  password_enabled: boolean;
  share_type: ShareType;
  expires_at: Date | null;
  sort_by: import('@/service/resource').ResourceSortBy;
  sort_order: import('@/service/resource').ResourceSortOrder;
  manual_sort_available: boolean;
}

export function parseShareInfo(data: any): ShareInfo {
  return {
    ...data,
    expires_at: data.expires_at ? new Date(data.expires_at) : null,
    sort_by: data.sort_by ?? 'updated_at',
    sort_order: data.sort_order ?? 'desc',
    manual_sort_available: data.manual_sort_available ?? false,
  };
}

export interface UpdateShareInfoReq {
  enabled?: boolean;
  all_resources?: boolean;
  require_login?: boolean;
  password?: string | null;
  share_type?: ShareType;
  expires_at?: Date | null;
  expires_seconds?: number;
  sort_by?: import('@/service/resource').ResourceSortBy;
  sort_order?: import('@/service/resource').ResourceSortOrder;
}

export interface ResourceMeta {
  id: string;
  name?: string;
  parent_id: string | null;
  resource_type: ResourceType;
  created_at?: string;
  updated_at?: string;
  attrs?: Record<string, any>;
  has_children?: boolean;
  read_only?: boolean;
}

export interface ResourceSummary {
  id: string;
  name: string;
  resource_type: ResourceType;
  attrs: Record<string, any>;
  content: string;
  has_children: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicShareInfo {
  id: string;
  all_resources: boolean;
  share_type: ShareType;
  username: string;
  // Absent on a chat-only share, which serves no resource metadata.
  resource?: ResourceMeta;
}

export type TaskStatus =
  | 'pending'
  | 'running'
  | 'finished'
  | 'canceled'
  | 'error'
  | 'timeout'
  | 'insufficient_quota';

export interface TaskAttrs {
  resource_id?: string;
  message_id?: string;
  conversation_id?: string;
}

export type TaskType =
  | 'collect'
  | 'collect_url'
  | 'web_analysis'
  | 'upsert_index'
  | 'delete_index'
  | 'file_reader'
  | 'file_reader_text'
  | 'file_reader_ppt'
  | 'file_reader_word'
  | 'file_reader_pdf'
  | 'file_reader_audio'
  | 'file_reader_video'
  | 'file_reader_image'
  | 'delete_conversation'
  | 'extract_tags'
  | 'generate_title'
  | 'generate_video_note'
  | 'generate_audio_note'
  | 'upsert_message_index'
  | 'update_memory';

export interface Task {
  failure_code?: string;
  id: string;
  status: TaskStatus;
  function: TaskType;
  created_at: string;
  attrs: TaskAttrs | null;
  started_at: string | null;
  ended_at: string | null;
  canceled_at: string | null;
  // Set when this task was emitted to replace a failed one: the id of that
  // failure, which the UI then stops showing.
  retried_from_task_id: string | null;
  can_cancel?: boolean;
  can_rerun?: boolean;
  can_redirect?: boolean;
}

export interface ApplicationAttrs {
  key?: string;
  url_link?: string;
  session_key?: string;
  qrcode_content?: string;
  qrcode_expires_at?: string;
  account_id?: string;
}

export interface Application extends IBase {
  id: string;
  namespace_id: string;
  user_id: string;
  app_id: string;
  api_key_id?: string;
  attrs?: ApplicationAttrs;
}

export interface UploadFileInfo {
  id: string;
  post_url: string;
  post_fields: [string, string][];
}

export interface DownloadFileInfo {
  url: string;
}
