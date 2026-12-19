import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import useConfig from '@/hooks/useConfig';
import { getChatHomeDraftScope } from '@/lib/chatBridge';
import { beginHomeChat, finishChat } from '@/lib/chatBusinessEvents';
import { http } from '@/lib/request';
import { AgentCredits } from '@/page/chat/agent-credits/AgentCredits';
import { useAgentCredits } from '@/page/chat/agent-credits/useAgentCredits';
import ChatArea from '@/page/chat/chat-input';
import {
  ChatCreatePayload,
  ConversationEntity,
  SendMessageParams,
} from '@/page/chat/chat-input/types';
import {
  resolveConversationImages,
  withUploadedImageParts,
} from '@/page/chat/conversation/uploadConversationImages';
import { ConversationDetail } from '@/page/chat/core/types/conversation';
import RecommendedQuestions, {
  RecommendedQuestionItem,
} from '@/page/chat/home/RecommendedQuestions';
import useSelectedResources from '@/page/chat/useSelectedResources';

import { useCopilotStore } from './copilotStore';

interface CopilotHomeProps {
  namespaceId: string;
}

export default function CopilotHome({ namespaceId }: CopilotHomeProps) {
  const { t } = useTranslation();
  const { config } = useConfig();
  const { agentCredits } = useAgentCredits(namespaceId, [], config.commercial);
  const { selectedResources, setSelectedResources } = useSelectedResources();
  const showConversation = useCopilotStore(state => state.showConversation);
  const draftScope = getChatHomeDraftScope(namespaceId);
  const [filledRecommendedQuestion, setFilledRecommendedQuestion] = useState<
    string | undefined
  >();

  useEffect(() => {
    setFilledRecommendedQuestion(undefined);
  }, [namespaceId]);
  const sendMessage = (params: SendMessageParams) => {
    const businessRequestId = beginHomeChat('copilot', params.clickEventId);
    return http
      .post(
        `/namespaces/${namespaceId}/conversations`,
        undefined,
        params.clickEventId
          ? { headers: { 'x-posthog-event-id': params.clickEventId } }
          : undefined
      )
      .then(async (conversation: ConversationEntity) => {
        const images = await resolveConversationImages(
          namespaceId,
          conversation.id,
          params.images,
          true,
          { clickEventId: params.clickEventId }
        );
        params.onImagesUploaded?.();
        sessionStorage.setItem(
          'chat-create-payload',
          JSON.stringify({
            ...params,
            ...(businessRequestId && { businessRequestId }),
            images,
            displayParts: withUploadedImageParts(params.displayParts, images),
            conversation: { id: conversation.id } as ConversationDetail,
          } as ChatCreatePayload)
        );
        showConversation(namespaceId, conversation.id);
      })
      .catch(error => {
        finishChat(businessRequestId, 'failed');
        throw error;
      });
  };
  const handleQuestionSelect = (item: RecommendedQuestionItem) => {
    setFilledRecommendedQuestion(item.question);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-2" data-chat-home>
      <div
        className="flex min-h-0 flex-1 flex-col justify-end"
        data-chat-composer
      >
        <div className="shrink-0">
          <RecommendedQuestions
            key={namespaceId}
            compact
            className="pl-0 pt-4 sm:pl-0"
            enabled={config.commercial}
            namespaceId={namespaceId}
            onSelect={handleQuestionSelect}
            footer={
              config.commercial && (
                <AgentCredits
                  compact
                  namespaceId={namespaceId}
                  agentCredits={agentCredits}
                />
              )
            }
          />
          <ChatArea
            key={draftScope}
            approvalModeResetKey={draftScope}
            imageUploadDisabled={
              agentCredits !== undefined &&
              agentCredits.agent_credits_remain <= 0
            }
            loading={false}
            composerSurface="home"
            messages={[]}
            namespaceId={namespaceId}
            navigatePrefix={`/${namespaceId}`}
            selectedResources={selectedResources}
            fillQuery={filledRecommendedQuestion}
            sendMessage={sendMessage}
            setSelectedResources={setSelectedResources}
          />
        </div>
      </div>
      <div
        data-chat-disclaimer
        className="truncate pt-2 text-center text-xs text-muted-foreground"
      >
        {t('chat.disclaimer')}
      </div>
    </div>
  );
}
