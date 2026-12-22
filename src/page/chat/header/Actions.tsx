import {
  History,
  MessageCirclePlus,
  MoreHorizontal,
  Plus,
  Search,
  SquarePen,
  Trash,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { ShareIcon } from '@/assets/icons/ShareIcon';
import { Button } from '@/components/Button';
import ConfirmDeleteDialog from '@/components/confirm-delete-dialog';
import {
  IconButton,
  sidebarToolbarIconButtonClassName,
} from '@/components/omnibox/IconButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import useApp from '@/hooks/useApp';
import { markBehaviorLeave } from '@/lib/behaviorNavigation';
import { resetChatForNamespaceSwitch } from '@/lib/chatBridge';
import { onOverlayClose, trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { clearChatInputDraft } from '@/page/chat/chat-input/chatInputDraft';
import {
  clearDeletedConversationState,
  getCachedConversationOrderIds,
  resolveAdjacentConversationId,
  selectAvailableAdjacentConversationId,
} from '@/page/chat/conversations/conversationNavigation';
import { CONVERSATION_SHARE_OPEN_EVENT } from '@/page/chat/share/conversationShareEvents';
import { useCopilotStore } from '@/page/copilot/copilotStore';
import ExpandCopilotButton from '@/page/copilot/ExpandCopilotButton';
import { navigateToResource } from '@/page/resource/resourceNavigation';
import { useMenuTriggerPress } from '@/page/sidebar/components/resource-tree/menuTriggerPress';

interface IProps {
  compact?: boolean;
  homePage: boolean;
  chatTitle: string;
  conversationId: string;
  conversationsPage: boolean;
  namespaceId: string;
  onChatCreate?: () => void;
  onChatHistory?: () => void;
  onChatSearch?: () => void;
}

interface DeleteTarget {
  conversationId: string;
  namespaceId: string;
  title: string;
}

export default function Actions(props: IProps) {
  const {
    homePage,
    compact = false,
    chatTitle,
    conversationId,
    conversationsPage,
    namespaceId,
    onChatCreate: onChatCreateOverride,
    onChatHistory: onChatHistoryOverride,
    onChatSearch,
  } = props;
  const app = useApp();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const resetCopilot = useCopilotStore(state => state.reset);
  const [removeTarget, setRemoveTarget] = useState<DeleteTarget | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const menuTriggerPress = useMenuTriggerPress();
  const renaming = useRef(false);
  const nextConversationsRef = useRef(
    new Map<string, Promise<string | null>>()
  );
  const namespaceIdRef = useRef(namespaceId);
  const visibleConversationId = conversationId;
  const visibleConversationIdRef = useRef(visibleConversationId);
  namespaceIdRef.current = namespaceId;
  visibleConversationIdRef.current = visibleConversationId;

  const handleDeleteSuccess = () => {
    if (!removeTarget) return;
    const target = removeTarget;
    const nextConversation =
      nextConversationsRef.current.get(target.conversationId) ??
      Promise.resolve(null);
    const navigationConversationIds = getCachedConversationOrderIds(
      target.namespaceId
    );
    nextConversationsRef.current.delete(target.conversationId);
    clearDeletedConversationState(target.namespaceId, target.conversationId);
    app.fire('chat:conversation:deleted', {
      namespaceId: target.namespaceId,
      conversationId: target.conversationId,
    });
    if (
      visibleConversationIdRef.current !== target.conversationId ||
      namespaceIdRef.current !== target.namespaceId
    ) {
      return;
    }
    void nextConversation.then(nextConversationId => {
      if (
        visibleConversationIdRef.current !== target.conversationId ||
        namespaceIdRef.current !== target.namespaceId
      ) {
        return;
      }
      const availableConversationId = selectAvailableAdjacentConversationId(
        target.namespaceId,
        target.conversationId,
        navigationConversationIds,
        nextConversationId
      );
      resetCopilot(target.namespaceId);
      navigateToResource(
        navigate,
        availableConversationId
          ? `/${target.namespaceId}/chat/${availableConversationId}`
          : `/${target.namespaceId}/chat`
      );
    });
  };

  const onChatHistory = () => {
    markBehaviorLeave('conversation', 'history');
    if (onChatHistoryOverride) {
      onChatHistoryOverride();
      return;
    }
    navigateToResource(navigate, `/${namespaceId}/chat/conversations`);
  };
  const onChatCreate = () => {
    markBehaviorLeave('conversation', 'new_conversation');
    if (onChatCreateOverride) {
      onChatCreateOverride();
      return;
    }
    if (conversationId) clearChatInputDraft(conversationId);
    resetChatForNamespaceSwitch(namespaceId);
    navigateToResource(navigate, `/${namespaceId}/chat`);
  };
  const handleAction = (id: string) => {
    if (id === 'rename') {
      renaming.current = true;
      app.fire('chat:title:edit');
      return;
    }
    if (id === 'delete') {
      const target = {
        conversationId,
        namespaceId,
        title: chatTitle,
      };
      setRemoveTarget(target);
      nextConversationsRef.current.set(
        conversationId,
        resolveAdjacentConversationId(namespaceId, conversationId).catch(
          () => null
        )
      );
      setRemoveOpen(true);
      return;
    }
  };

  return (
    <div className="flex items-center gap-1 text-sm">
      {compact && <ExpandCopilotButton namespaceId={namespaceId} />}
      {conversationsPage && onChatSearch && (
        <IconButton
          data-ph-capture-attribute-button-id="chat-header-search"
          trackName="chat_search_open"
          label={t('chat.conversations.search')}
          size="sm"
          tone="sidebar"
          onClick={onChatSearch}
        >
          <Search className="size-4" />
        </IconButton>
      )}
      {conversationId && !compact && (
        <IconButton
          data-ph-capture-attribute-button-id="chat-header-share"
          trackName="chat_share_open"
          label={t('chat.share.action')}
          size="sm"
          tone="sidebar"
          onClick={() =>
            app.fire(CONVERSATION_SHARE_OPEN_EVENT, {
              conversationId,
              initialSelection: 'all',
            })
          }
        >
          <ShareIcon className="size-4" />
        </IconButton>
      )}
      {!homePage && (
        <IconButton
          data-ph-capture-attribute-button-id="chat-header-new-chat"
          trackName="chat_conversation_create"
          label={t('chat.conversations.new_chat')}
          size="sm"
          tone="sidebar"
          onClick={onChatCreate}
        >
          <MessageCirclePlus className="size-4" />
        </IconButton>
      )}
      {!conversationsPage && (compact || !conversationId) && (
        <IconButton
          data-ph-capture-attribute-button-id="chat-header-history"
          trackName="chat_history_open"
          label={t('chat.conversations.history')}
          size="sm"
          tone="sidebar"
          onClick={onChatHistory}
        >
          <History className="size-4" />
        </IconButton>
      )}
      {conversationId && !compact && (
        <DropdownMenu>
          <Tooltip delayDuration={0}>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild {...menuTriggerPress.triggerProps}>
                <Button
                  trackName="chat_conversation_open"
                  variant="ghost"
                  size="icon"
                  className={cn(
                    sidebarToolbarIconButtonClassName,
                    'size-7 aria-expanded:bg-transparent'
                  )}
                >
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>{t('common.more_actions')}</TooltipContent>
          </Tooltip>
          <DropdownMenuContent
            onPointerDownOutside={onOverlayClose(
              'chat_overlay_close',
              'conversation_menu'
            )}
            align="end"
            className="w-56"
            {...menuTriggerPress.contentProps}
            onCloseAutoFocus={event => {
              menuTriggerPress.contentProps.onCloseAutoFocus(event);
              if (renaming.current) event.preventDefault();
              renaming.current = false;
            }}
          >
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onClick={() => {
                trackButtonClick('chat_conversation_create');
                onChatCreate();
              }}
            >
              <Plus className="size-4 text-muted-foreground" />
              <span>{t('chat.conversations.new_chat')}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onClick={() => {
                trackButtonClick('chat_history_open');
                onChatHistory();
              }}
            >
              <History className="size-4 text-muted-foreground" />
              <span>{t('chat.conversations.history')}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              className="cursor-pointer gap-2"
              onClick={() => {
                trackButtonClick('chat_conversation_edit');
                handleAction('rename');
              }}
            >
              <SquarePen className="size-4 text-muted-foreground" />
              <span>{t('chat.conversations.rename.option')}</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              className="cursor-pointer gap-2"
              onClick={() => {
                trackButtonClick('chat_conversation_delete');
                handleAction('delete');
              }}
            >
              <Trash className="size-4" />
              <span>{t('chat.conversations.delete.option')}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <ConfirmDeleteDialog
        dialogAnalytics={{
          'data-product-dialog': 'chat_delete_dialog',
          'data-dialog-params': JSON.stringify({
            chat_id: conversationId,
            entry: 'header',
          }),
        }}
        open={removeOpen}
        targetName={t('chat.conversations.name')}
        itemTitle={removeTarget?.title ?? ''}
        chatId={removeTarget?.conversationId ?? conversationId}
        deleteUrl={`/namespaces/${removeTarget?.namespaceId ?? namespaceId}/conversations/${removeTarget?.conversationId ?? ''}`}
        successMessage={t('chat.conversations.deleted')}
        successDescription={t('chat.conversations.deleted_description')}
        cancelTrackName="chat_conversation_cancel"
        confirmTrackName="chat_conversation_confirm"
        onOpenChange={setRemoveOpen}
        onSuccess={handleDeleteSuccess}
      />
    </div>
  );
}
