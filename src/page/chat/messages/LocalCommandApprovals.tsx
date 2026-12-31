import { ToolCallExecution } from '@/page/localRuntime/ConversationExecutions';

import { MessageStatus, OpenAIMessageRole } from '../core/types/chatResponse';
import type { MessageDetail } from '../core/types/conversation';
import { ToolCallStatus } from '../core/types/toolCall';
import {
  type buildMessageDisplayItems,
  isStoppedMessage,
} from './messageGroups';
import {
  isTerminalToolCallStatus,
  isToolTurnStopped,
  resolveToolCallStatus,
} from './role/assistantMessageUtils';

// A steer closes the tool message, not the command running in the background.
// Keep this exception local to approvals: other tools use the normal EOS rules.
function isBackgroundCommand(result?: MessageDetail) {
  return (
    result?.status === MessageStatus.SUCCESS &&
    result.attrs?.tool_call?.status === ToolCallStatus.RUNNING
  );
}

// Collect calls once across the visible branch. A new user message can start
// another turn while an earlier command is still waiting for a decision.
export function LocalCommandApprovals({
  items,
  messages,
}: {
  items: ReturnType<typeof buildMessageDisplayItems>;
  messages: MessageDetail[];
}) {
  const results = new Map<string, MessageDetail>();
  for (const row of messages) {
    const { role, tool_call_id } = row.message;
    if (role === OpenAIMessageRole.TOOL && tool_call_id)
      results.set(tool_call_id, row);
  }

  const candidates = new Map<string, boolean>();
  for (const item of items) {
    // Legacy inline messages render their own execution cards.
    if (item.type === 'message' && !item.suppressProcessUi) continue;
    if (
      item.type === 'collapsed_process' &&
      (item.stopped || isStoppedMessage(item.finalMessage))
    )
      continue;
    const steps = item.type === 'message' ? [item.message] : item.messages;
    for (const step of steps) {
      if (
        step.message.role !== OpenAIMessageRole.ASSISTANT ||
        step.status === MessageStatus.FAILED ||
        isStoppedMessage(step)
      )
        continue;
      const calls = step.message.tool_calls?.length
        ? step.message.tool_calls
        : step.tool_call_summaries;
      for (const call of calls ?? []) {
        const name = 'function' in call ? call.function.name : call.name;
        if (!call.id || name !== 'execute_local_command') continue;
        const result = results.get(call.id);
        const background = isBackgroundCommand(result);
        if (
          (!background &&
            isTerminalToolCallStatus(resolveToolCallStatus(result))) ||
          isToolTurnStopped(messages, step.id)
        )
          continue;
        // Older, incomplete history may have no execution at all. Only wait
        // for a missing row for current calls or an explicitly active tool.
        const watchMissing = !!result || !!item.latestTurn;
        candidates.set(call.id, watchMissing || !!candidates.get(call.id));
      }
    }
  }
  return [...candidates].map(([id, watchMissing]) => (
    <ToolCallExecution
      key={id}
      toolCallId={id}
      toolCallDone={!watchMissing}
      placement="approval"
    />
  ));
}
