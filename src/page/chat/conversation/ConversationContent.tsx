import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import { Marker, MarkerContent, MarkerIcon } from '@/components/ui/Marker';
import { Spinner } from '@/components/ui/Spinner';
import { VisibleChatError } from '@/lib/VisibleChatError';
import { AgentCredits } from '@/page/chat/agent-credits/AgentCredits';
import { useAgentCredits } from '@/page/chat/agent-credits/useAgentCredits';
import ChatArea from '@/page/chat/chat-input';
import type { ThinkingSelection } from '@/page/chat/chat-input/useThinkingLevel';
import type useContext from '@/page/chat/conversation/useContext';
import { MessageStatus } from '@/page/chat/core/types/chatResponse';
import { CreditsLowBalanceNotice } from '@/page/chat/credits-low-balance/CreditsLowBalanceNotice';
import { Messages } from '@/page/chat/messages';
import { MessageIndex } from '@/page/chat/messages/MessageIndex';
import { ConversationShareActions } from '@/page/chat/share/ConversationShareControls';
import type { useConversationShare } from '@/page/chat/share/useConversationShare';

import { MessageDetailsContext } from './MessageDetailsContext';
import Scrollbar from './Scrollbar';

type ConversationContext = ReturnType<typeof useContext>;
type ConversationShareController = ReturnType<typeof useConversationShare>;

export function ConversationMessageList({
  compact,
  context,
  share,
}: {
  compact: boolean;
  context: ConversationContext;
  share: ConversationShareController;
}) {
  const { t } = useTranslation();
  return (
    <MessageDetailsContext.Provider value={context.loadDetails}>
      <Scrollbar
        onLoadOlder={context.loadMore}
        hasMore={context.conversation.has_more}
        loadingOlder={context.loadingHistory}
        historyError={context.historyError}
        resetKey={context.conversation.id}
        sideContent={
          compact || share.isSelecting ? undefined : (
            <MessageIndex messages={context.messages} />
          )
        }
      >
        {context.messages.length <= 0 ? (
          <div className="flex items-center justify-end space-y-4">
            <Button disabled size="sm" variant="secondary">
              <Spinner />
            </Button>
          </div>
        ) : (
          <>
            <Messages
              conversation={context.conversation}
              messages={context.messages}
              isGenerating={context.loading}
              messageOperator={context.messageOperator}
              onEdit={context.onEdit}
              onRegenerate={context.onRegenerate}
              onShareMessage={messageId => share.open(messageId, 'latest')}
              regeneratingParentId={context.regeneratingParentId}
              decisionBusy={context.busyDecision}
              onRetryDecision={context.retryDecision}
              shareSelection={{
                isSelecting: share.isSelecting,
                messageGroupIds: share.messageGroupIds,
                onToggleGroup: share.toggleGroup,
                selectedGroupIds: share.selectedGroupIds,
              }}
            />
            {context.waitingForAssistantDelta &&
              context.messages.at(-1)?.message.role === 'user' &&
              context.messages.at(-1)?.status === MessageStatus.SUCCESS && (
                <Marker role="status" className="mt-4">
                  <MarkerIcon>
                    <Spinner />
                  </MarkerIcon>
                  <MarkerContent className="shimmer">
                    {t('chat.delivery.thinking')}
                  </MarkerContent>
                </Marker>
              )}
            {(context.streamState === 'recovering' ||
              context.streamState === 'offline') && (
              <Marker role="status" className="mt-4">
                <MarkerIcon>
                  <Spinner />
                </MarkerIcon>
                <MarkerContent
                  className={
                    context.streamState === 'recovering' ? 'shimmer' : undefined
                  }
                >
                  {t(`chat.stream.${context.streamState}`)}
                </MarkerContent>
              </Marker>
            )}
          </>
        )}
        {context.submissions
          ?.filter(
            item =>
              item.disposition !== 'failed' &&
              item.query &&
              !context.messages.some(
                message =>
                  message.id === item.client_request_id ||
                  message.attrs?.client_request_id === item.client_request_id
              )
          )
          .map(item => (
            <div
              key={item.client_request_id}
              className="ml-auto mt-4 w-fit max-w-full whitespace-pre-wrap break-words rounded-lg bg-secondary px-3 py-2 text-secondary-foreground sm:max-w-[75%] dark:bg-card dark:text-card-foreground"
            >
              {item.query}
            </div>
          ))}
      </Scrollbar>
    </MessageDetailsContext.Provider>
  );
}

export function ConversationFooter({
  compact,
  commercial,
  context,
  share,
}: {
  compact: boolean;
  commercial: boolean;
  context: ConversationContext;
  share: ConversationShareController;
}) {
  const { t } = useTranslation();
  const creditsEnabled = commercial && !share.isSelecting;
  const { agentCredits } = useAgentCredits(
    context.namespaceId,
    context.messages,
    creditsEnabled,
    true
  );
  const imageUploadDisabled =
    agentCredits !== undefined && agentCredits.agent_credits_remain <= 0;
  const [thinkingSelection, setThinkingSelection] =
    useState<ThinkingSelection>();

  useEffect(() => {
    setThinkingSelection(undefined);
  }, [context.conversation.id, context.namespaceId]);

  if (share.isSelecting) {
    return (
      <ConversationShareActions
        allSelected={share.allSelected}
        canShare={share.hasSelection}
        isSharing={share.isSharing}
        onClose={share.close}
        onShare={share.share}
        onToggleAll={share.toggleAll}
        selectedCount={share.selectedCount}
        sharingChannel={share.sharingChannel}
      />
    );
  }

  return (
    <div
      className="relative z-20 flex min-h-0 max-h-full min-w-0 shrink-0 justify-center bg-background px-4"
      data-chat-composer
    >
      <div className="min-w-0 w-full max-w-3xl">
        {commercial && (
          <AgentCredits
            compact={compact}
            namespaceId={context.namespaceId}
            agentCredits={agentCredits}
          />
        )}
        {context.submissions
          ?.filter(item => item.disposition === 'failed')
          .map(item => (
            <div
              role="status"
              key={item.client_request_id}
              className="mb-1 truncate px-3 text-sm text-muted-foreground"
              title={item.error ?? item.query}
            >
              <VisibleChatError
                data={{
                  text: t('chat.delivery.send_failed'),
                  surface: 'inline',
                  chatId: context.conversation.id,
                  requestId: item.client_request_id,
                  messageId: item.id,
                }}
              />{' '}
              · {item.query}
            </div>
          ))}
        {creditsEnabled && (
          <CreditsLowBalanceNotice
            namespaceId={context.namespaceId}
            remainingCredits={agentCredits?.agent_credits_remain}
            experiment={agentCredits?.low_balance_experiment}
            selectedEdition={thinkingSelection?.edition}
          />
        )}
        {!context.initialSendPending && (
          <ChatArea
            key={context.conversation.id}
            composerSurface="conversation"
            selectedResources={context.selectedResources}
            setSelectedResources={context.setSelectedResources}
            messages={context.messages}
            namespaceId={context.namespaceId}
            navigatePrefix={`/${context.namespaceId}`}
            initialApprovalMode={context.initialApprovalMode}
            approvalModeResetKey={context.conversation.id}
            onApprovalModeChange={context.setApprovalMode}
            suppressInitialToolRestore={context.suppressInitialToolRestore}
            sendMessage={context.sendMessage}
            steerMessage={context.steerMessage}
            textWhilePending
            loading={context.loading}
            imageUploadDisabled={imageUploadDisabled}
            proUnsupported={imageUploadDisabled}
            waitingForAssistantDelta={context.waitingForAssistantDelta}
            streamState={context.streamState}
            onStop={context.onStop}
            onThinkingSelectionChange={setThinkingSelection}
          />
        )}
        <div
          data-chat-disclaimer
          className="truncate pt-2 text-center text-xs text-muted-foreground"
        >
          {t('chat.disclaimer')}
        </div>
      </div>
    </div>
  );
}
