import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate, useParams } from 'react-router-dom';

import useConfig from '@/hooks/useConfig';
import useUser from '@/hooks/useUser';
import { currentClickId } from '@/lib/buttonInteraction';
import { getChatHomeDraftScope, setPendingChatPayload } from '@/lib/chatBridge';
import { beginHomeChat, finishChat } from '@/lib/chatBusinessEvents';
import { reportChatError } from '@/lib/chatErrorTracking';
import { http } from '@/lib/request';
import { AgentCredits } from '@/page/chat/agent-credits/AgentCredits';
import { useAgentCredits } from '@/page/chat/agent-credits/useAgentCredits';
import {
  ChatMessageDisplayPart,
  ConversationEntity,
  SendMessageParams,
} from '@/page/chat/chat-input/types';
import { withUploadedImageParts } from '@/page/chat/conversation/uploadConversationImages';
import { createClientKey } from '@/page/chat/core/clientKey';
import {
  MessageStatus,
  OpenAIMessageRole,
} from '@/page/chat/core/types/chatResponse';
import { UserMessage } from '@/page/chat/messages/role/UserMessage';
import { navigateToResource } from '@/page/resource/resourceNavigation';

import ChatArea from './chat-input';
import type { ThinkingSelection } from './chat-input/useThinkingLevel';
import { shouldShowChatHomeOnboarding } from './chatHomeOnboarding';
import Scrollbar from './conversation/Scrollbar';
import FeatureCards from './home/FeatureCards';
import RecommendedQuestions, {
  RecommendedQuestionItem,
} from './home/RecommendedQuestions';
import useSelectedResources from './useSelectedResources.ts';

export default function ChatHomePage() {
  const [pendingMessage, setPendingMessage] =
    useState<SendMessageParams | null>(null);
  const pendingClientKey = useRef(createClientKey());
  const [sendFailed, setSendFailed] = useState(false);
  const [pendingDisplayParts, setPendingDisplayParts] = useState<
    ChatMessageDisplayPart[] | undefined
  >();

  useEffect(() => {
    const previewUrls: string[] = [];
    const images = pendingMessage?.images?.map(image => {
      if ('file' in image) {
        const url = URL.createObjectURL(image.file);
        previewUrls.push(url);
        return { attachment_id: image.id, name: image.name, url };
      }
      return image;
    });
    setPendingDisplayParts(
      withUploadedImageParts(pendingMessage?.displayParts, images ?? [])
    );
    return () => previewUrls.forEach(url => URL.revokeObjectURL(url));
  }, [pendingMessage]);
  const params = useParams();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const namespaceId = params.namespace_id || '';
  const [hasConversationHistory, setHasConversationHistory] = useState<{
    scope: string;
    exists: boolean;
  } | null>(null);
  const { config } = useConfig();
  const { agentCredits } = useAgentCredits(namespaceId, [], config.commercial);
  const imageUploadDisabled =
    agentCredits !== undefined && agentCredits.agent_credits_remain <= 0;
  const { uid, user, loading: userLoading } = useUser();
  const { selectedResources, setSelectedResources } = useSelectedResources();
  const thinkingSelectionRef = useRef<ThinkingSelection | undefined>(undefined);
  const [filledRecommendedQuestion, setFilledRecommendedQuestion] = useState<
    string | undefined
  >();
  const location = useLocation();
  useEffect(() => {
    if (!location.state?.focusInviteComposer) return;
    const frame = requestAnimationFrame(() => {
      document
        .querySelector<HTMLTextAreaElement>(
          'textarea[data-business-target="ai_composer"]:not([readonly])'
        )
        ?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [location.key, location.state]);
  const chatHomeDraftScope = getChatHomeDraftScope(namespaceId);

  useEffect(() => {
    setFilledRecommendedQuestion(undefined);
  }, [namespaceId]);

  const historyScope = JSON.stringify([uid, namespaceId]);

  useEffect(() => {
    let active = true;

    if (!namespaceId) {
      setHasConversationHistory({ scope: historyScope, exists: true });
      return;
    }

    setHasConversationHistory(null);

    http
      .get<{ data?: unknown[] }>(
        `/namespaces/${namespaceId}/conversations?offset=0&limit=1&order=desc`,
        {
          mute: true,
        }
      )
      .then(conversations => {
        if (!active) {
          return;
        }
        setHasConversationHistory({
          scope: historyScope,
          exists: (conversations.data?.length ?? 0) > 0,
        });
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setHasConversationHistory({ scope: historyScope, exists: true });
      });

    return () => {
      active = false;
    };
  }, [historyScope, namespaceId]);

  const canFetchOnboardingQuery =
    Boolean(uid && user.id === uid && !userLoading && !pendingMessage) &&
    shouldShowChatHomeOnboarding({
      hasConversationHistory:
        hasConversationHistory?.scope === historyScope
          ? hasConversationHistory.exists
          : null,
      remainingCredits: agentCredits?.agent_credits_remain,
    });
  const onboardingRequest = useMemo(
    () =>
      canFetchOnboardingQuery ? { historyScope, locale: i18n.language } : null,
    [canFetchOnboardingQuery, historyScope, i18n.language]
  );
  const [onboardingResult, setOnboardingResult] = useState<{
    request: NonNullable<typeof onboardingRequest>;
    query: string | null;
  }>();

  useEffect(() => {
    if (!onboardingRequest) return;

    const controller = new AbortController();
    http
      .get<{ query: string | null }>('/chat/onboarding-query', {
        params: { locale: onboardingRequest.locale },
        signal: controller.signal,
        mute: true,
      })
      .then(({ query }) => {
        if (!controller.signal.aborted) {
          setOnboardingResult({ request: onboardingRequest, query });
        }
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, [onboardingRequest]);

  const defaultHomeInput =
    onboardingResult?.request === onboardingRequest
      ? (onboardingResult.query ?? undefined)
      : undefined;

  const sendMessage = async ({
    posthogEventId,
    query,
    isOnboardingQuery,
    edition,
    level,
    tools,
    selectedResources,
    mode,
    displayParts,
    composerState,
    approvalMode,
    recommendedQuestionId,
    images,
  }: SendMessageParams) => {
    setSendFailed(false);
    const businessRequestId = beginHomeChat('conversation', posthogEventId);
    try {
      if (isOnboardingQuery) {
        edition = 'pro';
        level = 'low';
        approvalMode = 'auto_approve';
      }
      // Uploading images delays navigation; dismiss the keyboard before awaiting it.
      (document.activeElement as HTMLElement | null)?.blur();
      const conversation = await http.post<ConversationEntity>(
        `/namespaces/${namespaceId}/conversations`,
        undefined,
        { posthogEventId }
      );
      const payload = {
        ...(businessRequestId && { businessRequestId }),
        ...(posthogEventId && { posthogEventId }),
        query,
        edition,
        level,
        tools,
        selectedResources,
        mode,
        displayParts,
        composerState,
        approvalMode,
        recommendedQuestionId,
        images,
      };
      setPendingMessage(payload);
      setPendingChatPayload(conversation.id, payload);
      sessionStorage.setItem(
        'chat-create-payload',
        JSON.stringify({
          ...(businessRequestId && { businessRequestId }),
          ...(posthogEventId && { posthogEventId }),
          mode,
          query,
          edition,
          level,
          tools,
          selectedResources,
          displayParts,
          composerState,
          approvalMode,
          recommendedQuestionId,
          conversation: { id: conversation.id },
        })
      );
      navigateToResource(navigate, `/${namespaceId}/chat/${conversation.id}`);
    } catch (error) {
      finishChat(businessRequestId, 'failed');
      reportChatError(error, {
        channel: 'web',
        stage: 'prepare',
        clientState: 'creating_conversation',
      });
      setSendFailed(true);
    }
  };
  const handleQuestionSelect = (item: RecommendedQuestionItem) => {
    setFilledRecommendedQuestion(item.question);
  };

  return (
    <div
      className={
        pendingMessage
          ? 'flex min-h-0 max-h-full min-w-0 flex-1 flex-col overflow-hidden'
          : 'flex justify-center flex-1 p-4 overflow-auto'
      }
    >
      {pendingMessage && (
        <Scrollbar>
          <UserMessage
            hideActions
            message={{
              id: 'pending-home-query',
              clientKey: pendingClientKey.current,
              message: {
                role: OpenAIMessageRole.USER,
                content: pendingMessage.query,
              },
              status: sendFailed ? MessageStatus.FAILED : MessageStatus.PENDING,
              parent_id: '',
              children: [],
              attrs: {
                pending_query: true,
                tools: pendingMessage.tools.map(name => ({ name })),
                user_context: {
                  selected_resources: pendingMessage.selectedResources.map(
                    context => context.resource.id
                  ),
                },
                composer: { display_parts: pendingDisplayParts },
              },
            }}
            onEdit={() =>
              void sendMessage({
                ...pendingMessage,
                posthogEventId: currentClickId(),
              })
            }
          />
        </Scrollbar>
      )}
      <div
        className={
          pendingMessage
            ? 'relative z-20 flex min-h-0 max-h-full min-w-0 shrink-0 justify-center bg-background px-4'
            : '@container flex min-h-full w-full max-w-3xl flex-col justify-start gap-8 py-0 sm:justify-center sm:gap-16 sm:py-8'
        }
        data-chat-composer={pendingMessage ? '' : undefined}
      >
        <div
          className={
            pendingMessage ? 'min-w-0 w-full max-w-3xl' : 'flex flex-col'
          }
        >
          {pendingMessage ? (
            config.commercial && (
              <AgentCredits
                namespaceId={namespaceId}
                agentCredits={agentCredits}
              />
            )
          ) : (
            <RecommendedQuestions
              className="min-h-32 sm:min-h-44"
              key={namespaceId}
              enabled={config.commercial}
              namespaceId={namespaceId}
              onSelect={handleQuestionSelect}
              footer={
                config.commercial && (
                  <AgentCredits
                    namespaceId={namespaceId}
                    agentCredits={agentCredits}
                  />
                )
              }
            />
          )}
          <ChatArea
            onThinkingSelectionChange={selection => {
              thinkingSelectionRef.current = selection;
            }}
            key={chatHomeDraftScope}
            composerSurface="home"
            messages={[]}
            namespaceId={namespaceId}
            navigatePrefix={`/${namespaceId}`}
            approvalModeResetKey={chatHomeDraftScope}
            selectedResources={selectedResources}
            setSelectedResources={setSelectedResources}
            loading={!!pendingMessage && !sendFailed}
            imageUploadDisabled={imageUploadDisabled}
            proUnsupported={imageUploadDisabled}
            onboardingQuery={defaultHomeInput}
            fillQuery={filledRecommendedQuestion}
            sendMessage={sendMessage}
          />
          {pendingMessage && (
            <div
              data-chat-disclaimer
              className="truncate pt-2 text-center text-xs text-muted-foreground"
            >
              {t('chat.disclaimer')}
            </div>
          )}
        </div>
        {!pendingMessage && <FeatureCards />}
      </div>
    </div>
  );
}
