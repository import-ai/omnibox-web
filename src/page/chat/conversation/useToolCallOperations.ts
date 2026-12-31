import { useEffect, useMemo } from 'react';

import useApp from '@/hooks/useApp';

import { MessageStatus, OpenAIMessageRole } from '../core/types/chatResponse';
import type { MessageDetail } from '../core/types/conversation';
import { ToolCallStatus } from '../core/types/toolCall';
import { collectStreamingToolCallOperations } from '../messages/role/toolCallOperations';
import {
  type ConversationCacheScope,
  getCachedConversation,
  getCurrentUserId,
} from './conversationCache';

/** Consume results on the active branch independently of the process disclosure. */
export default function useToolCallOperations(
  scope: ConversationCacheScope,
  conversationId: string,
  messages: MessageDetail[]
) {
  const app = useApp();
  const processed = useMemo(() => {
    // Switching between Copilot and the full page can restore live flags from cache.
    const cached = getCachedConversation(scope, conversationId);
    const ids = new Set<string>();
    for (const row of Object.values(cached?.mapping ?? {})) {
      if (
        row.message.role === OpenAIMessageRole.TOOL &&
        row.status === MessageStatus.SUCCESS &&
        row.attrs?.tool_call?.status === ToolCallStatus.SUCCESS
      )
        ids.add(row.id);
    }
    return ids;
  }, [scope, conversationId]);

  useEffect(() => {
    if (!scope.userId || getCurrentUserId() !== scope.userId) return;
    const operations = collectStreamingToolCallOperations(messages, processed);
    if (!operations.length) return;
    const refreshingParents = new Set<string>();
    for (const { name, args } of operations) {
      if (name === 'refresh_resource_children' && args?.resource_id)
        refreshingParents.add(args.resource_id);
    }
    for (const { name, args } of operations) {
      if (
        (name === 'update_resource' && refreshingParents.size) ||
        (name === 'refresh_resource_children' && refreshingParents.size > 1)
      ) {
        app.fire(name, args?.resource_id, { refreshingParents });
      } else {
        app.fire(name, args?.resource_id);
      }
    }
  }, [app, messages, processed, scope.userId]);
}
