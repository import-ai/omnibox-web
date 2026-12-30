import { ToolCallExecution } from '@/page/localRuntime/ConversationExecutions';

import { MessageStatus, OpenAIMessageRole } from '../core/types/chatResponse';
import type { MessageDetail } from '../core/types/conversation';
import { isStoppedMessage } from './messageGroups';
import {
  findToolMessageForToolCall,
  isTerminalToolCallStatus,
  isToolTurnStopped,
  resolveToolCallStatus,
} from './role/assistantMessageUtils';

// The process body is lazy. Watch local calls from its lightweight history
// summaries as well as live messages, without loading reasoning or arguments.
export function LocalCommandApprovals({
  process,
  messages,
}: {
  process: MessageDetail[];
  messages: MessageDetail[];
}) {
  const ids = new Set<string>();
  for (const step of process) {
    if (
      step.message.role !== OpenAIMessageRole.ASSISTANT ||
      step.status === MessageStatus.FAILED ||
      isStoppedMessage(step)
    )
      continue;
    const calls = step.message.tool_calls?.length
      ? step.message.tool_calls.map(call => ({
          id: call.id,
          name: call.function.name,
        }))
      : step.tool_call_summaries;
    for (const call of calls ?? []) {
      if (!call.id || call.name !== 'execute_local_command') continue;
      const result = findToolMessageForToolCall(messages, call.id);
      if (
        !isTerminalToolCallStatus(resolveToolCallStatus(result)) &&
        !isToolTurnStopped(messages, step.id)
      )
        ids.add(call.id);
    }
  }
  return [...ids].map(id => (
    <ToolCallExecution
      key={id}
      toolCallId={id}
      toolCallDone={false}
      placement="approval"
    />
  ));
}
