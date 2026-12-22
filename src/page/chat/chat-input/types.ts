import { ResourceMeta } from '@/interface.ts';
import { ConversationDetail } from '@/page/chat/core/types/conversation.ts';

import type { ComposerState } from './composerState';

export enum ToolType {
  WEB_SEARCH = 'web_search',
  PRIVATE_SEARCH = 'private_search',
  REASONING = 'reasoning',
}

export type PrivateSearchResourceType = 'resource' | 'folder';

export interface IResTypeContext {
  type: PrivateSearchResourceType;
  resource: ResourceMeta;
  navigateState?: Record<string, unknown>;
}

export enum ChatMode {
  ASK = 'ask',
  WRITE = 'write',
}

export interface IChatTool {
  name: ToolType;
}

export interface WebSearch extends IChatTool {
  name: ToolType.WEB_SEARCH;
}

export interface PrivateSearchResource {
  name: string;
  id: string;
  type: PrivateSearchResourceType;
  resource_type?: ResourceMeta['resource_type'];
  attrs?: ResourceMeta['attrs'];
}

export type VisibleToolType = Exclude<ToolType, ToolType.PRIVATE_SEARCH>;

export type ChatMessageDisplayPart =
  | {
      type: 'text';
      text: string;
    }
  | {
      type: 'tool';
      tool: VisibleToolType;
    }
  | {
      type: 'resource';
      resource: PrivateSearchResource;
    }
  | {
      type: 'image';
      attachment_id: string;
      name: string;
      preview_url: string;
    };

export interface ChatImageInput {
  attachment_id: string;
  url: string;
  name: string;
}

export interface ComposerChatImage {
  id: string;
  name: string;
  url: string;
  file: File;
}

export interface PrivateSearch extends IChatTool {
  name: ToolType.PRIVATE_SEARCH;
  resources?: PrivateSearchResource[];
}

export interface Reasoning extends IChatTool {
  name: ToolType.REASONING;
}

export type ChatTool = WebSearch | PrivateSearch | Reasoning;

export enum AgentRequestChannel {
  WEB = 'web',
  MOBILE = 'mobile',
  MINI_PROGRAM = 'mini_program',

  OPEN_API = 'open_api',

  WEB_SHARE = 'web_share',
  MOBILE_SHARE = 'mobile_share',
  MINI_PROGRAM_SHARE = 'mini_program_share',
}

export interface ChatRequestBody {
  approval_mode?: ApprovalMode;
  client_request_id?: string;
  conversation_id: string;
  query: string;
  tools?: ChatTool[];
  parent_message_id?: string;
  recommended_question_id?: string;
  enable_thinking?: boolean;
  edition?: 'basic' | 'pro';
  level?: string;
  lang?: '简体中文' | 'English';
  namespace_id?: string;
  current_resource_id?: string;
  share_id?: string;
  share_password?: string;
  tool_call?: {
    decisions: Decision[];
  };
  channel: AgentRequestChannel;
  images?: ChatImageInput[];
  follow_latest?: boolean;
}

export type DecisionType = 'approve' | 'reject';

export type Decision = {
  type: DecisionType;
  // Tool result the model reads for a rejected call.
  message?: string;
  // Record the rejection and stop before the model runs again; the user's
  // next message is sent as a turn of its own.
  end_turn?: boolean;
};

// Same reason the chat bots send when the user moves on without deciding.
export const DEFAULT_REJECT_REASON =
  '用户没有批准这个操作，而是发送了新的消息，请不要重试该操作。';

export function defaultRejectDecisions(count: number): Decision[] {
  return Array.from({ length: Math.max(count, 1) }, () => ({
    type: 'reject' as const,
    message: DEFAULT_REJECT_REASON,
    end_turn: true,
  }));
}

export type ApprovalMode = 'manual' | 'auto_approve' | 'auto_reject';

export interface SendMessageParams {
  businessRequestId?: string;
  posthogEventId?: string;
  query: string;
  isOnboardingQuery?: boolean;
  tools: ToolType[];
  selectedResources: IResTypeContext[];
  mode: ChatMode;
  displayParts?: ChatMessageDisplayPart[];
  composerState?: ComposerState;
  decisions?: Decision[];
  approvalMode?: ApprovalMode;
  recommendedQuestionId?: string;
  images?: Array<ChatImageInput | ComposerChatImage>;
  onImagesUploaded?: () => void;
  edition?: 'basic' | 'pro';
  level?: string;
}

export interface ChatCreatePayload extends SendMessageParams {
  conversation: ConversationDetail;
}

export interface ConversationEntity {
  id: string;
  namespaceId: string;
  userId: string;
  title: string;
  shareId: string;
  recommendedQuestionId: string | null;
}
