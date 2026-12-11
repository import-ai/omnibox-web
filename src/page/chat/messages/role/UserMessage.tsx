import { format } from 'date-fns';
import { ChevronLeft, ChevronRight, Pencil } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';

import { ShareIcon } from '@/assets/icons/ShareIcon';
import { Button } from '@/components/Button';
import Copy from '@/components/copy';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
import { Spinner } from '@/components/ui/Spinner';
import { Textarea } from '@/components/ui/textarea';
import type { ResourceMeta } from '@/interface';
import { cn } from '@/lib/utils';
import { WEB_SEARCH_QUERY_TOKEN } from '@/page/chat/chat-input/composerQuery';
import { InlineChatToken } from '@/page/chat/chat-input/InlineChatToken';
import { ToolType } from '@/page/chat/chat-input/types';
import { MessageOperator } from '@/page/chat/core/messageOperator.ts';
import { MessageStatus } from '@/page/chat/core/types/chatResponse';
import { MessageDetail } from '@/page/chat/core/types/conversation';
import { useMessageSiblings } from '@/page/chat/core/useMessageSiblings.ts';
import { fetchResourcesByIds } from '@/service/resource';
import { fetchShareResource } from '@/service/share';

import { getCachedMessageDisplayParts } from '../messageDisplayPartsCache';
import { MessageChannelTime } from './MessageChannelTime';
import { UserMessageImages } from './UserMessageImages';
import {
  buildResourceNameById,
  collectUserMessageResourceIds,
  createUserMessageCopyHtml,
  formatUserContextResourceLabel,
  getUserMessageImages,
  getUserMessageResources,
  getUserMessageToolTokens,
  hasVisibleUserMessageResources,
  resourceMetaFromPrivateSearchResource,
  splitDisplayPartsByLine,
  splitUserMessageResourceTokens,
  withoutUserMessageImages,
} from './userMessageTokens';

export type EditUserMessage = (
  messageId: string,
  newContent: string,
  onAccepted?: () => void,
  ownsDraft?: () => boolean
) => void | Promise<void>;

interface IProps {
  hideActions?: boolean;
  message: MessageDetail;
  messageOperator?: MessageOperator;
  onEdit: EditUserMessage;
  onShare?: (messageId: string) => void;
}

export function UserMessage(props: IProps) {
  const {
    hideActions = false,
    message,
    messageOperator,
    onEdit,
    onShare,
  } = props;
  const { t } = useTranslation();
  const params = useParams();
  const resourceLinkPrefix = params.share_id
    ? `/s/${params.share_id}`
    : params.namespace_id
      ? `/${params.namespace_id}`
      : '';
  const openAIMessage = message.message;
  const lines = openAIMessage.content?.split('\n') || [];
  const [resourceMetaById, setResourceMetaById] = useState<
    Record<string, ResourceMeta>
  >({});

  const [isEditing, setIsEditing] = useState(false);
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false);
  const submittingEdit = useRef(false);
  const draftOwner = useRef<object | null>(null);
  useEffect(
    () => () => {
      draftOwner.current = null;
    },
    []
  );
  const [editedContent, setEditedContent] = useState(
    openAIMessage.content || ''
  );

  const { siblings, currentIndex, hasSiblings, handlePrevious, handleNext } =
    useMessageSiblings(message.id, messageOperator);

  const handleEditClick = () => {
    draftOwner.current = {};
    setEditedContent(
      (openAIMessage.content || '').replaceAll(
        WEB_SEARCH_QUERY_TOKEN,
        `[${t('chat.tools.web_search')}]`
      )
    );
    setIsEditing(true);
  };

  const handleSave = async () => {
    if (!editedContent.trim() || submittingEdit.current) return;
    const owner = draftOwner.current;
    const ownsDraft = () => owner !== null && draftOwner.current === owner;
    submittingEdit.current = true;
    setIsSubmittingEdit(true);
    try {
      await onEdit(
        message.id,
        editedContent.replaceAll(
          `[${t('chat.tools.web_search')}]`,
          WEB_SEARCH_QUERY_TOKEN
        ),
        () => {
          if (!ownsDraft()) return;
          setIsEditing(false);
          setEditedContent('');
        },
        ownsDraft
      );
    } finally {
      submittingEdit.current = false;
      setIsSubmittingEdit(false);
    }
  };

  const handleCancel = () => {
    draftOwner.current = null;
    setEditedContent(openAIMessage.content || '');
    setIsEditing(false);
  };

  const selectedResources = message.attrs?.user_context?.selected_resources;
  const channel = message.attrs?.user_context?.channel;
  const isSavedResource = Boolean(message.attrs?.user_context?.saved_resource);
  const createdAt = message.created_at
    ? format(new Date(message.created_at), 'yyyy-MM-dd HH:mm:ss')
    : null;
  const displayParts =
    message.attrs?.composer?.display_parts ??
    getCachedMessageDisplayParts(message.id) ??
    (message.attrs?.client_request_id
      ? getCachedMessageDisplayParts(message.attrs.client_request_id)
      : undefined);
  const images = getUserMessageImages(displayParts);
  const contentDisplayParts = withoutUserMessageImages(displayParts);
  const resources = getUserMessageResources(message.attrs?.tools);
  const displayResources =
    displayParts
      ?.filter(part => part.type === 'resource')
      .map(part => part.resource) ?? [];
  const showSelectedResourcesTip =
    !!selectedResources?.length &&
    !hasVisibleUserMessageResources(
      openAIMessage.content,
      message.attrs?.tools,
      displayParts
    );
  const toolTokens = getUserMessageToolTokens(
    message.attrs?.tools,
    message.attrs?.enable_thinking
  ).filter(
    tool =>
      tool !== ToolType.WEB_SEARCH ||
      !openAIMessage.content?.includes(WEB_SEARCH_QUERY_TOKEN)
  );
  const resourceIdsKey = collectUserMessageResourceIds(
    [...resources, ...displayResources],
    selectedResources
  ).join(',');
  const resourceNameById = buildResourceNameById(
    [...resources, ...displayResources],
    resourceMetaById
  );

  useEffect(() => {
    const namespaceId = params.namespace_id;
    const shareId = params.share_id;
    if (!resourceIdsKey || (!namespaceId && !shareId)) return;

    let cancelled = false;
    const ids = resourceIdsKey.split(',');
    const request = namespaceId
      ? fetchResourcesByIds(namespaceId, ids)
      : Promise.all(ids.map(id => fetchShareResource(shareId as string, id)));

    void request
      .then((fetchedResources: ResourceMeta[]) => {
        if (cancelled) return;
        setResourceMetaById(prev => ({
          ...prev,
          ...Object.fromEntries(
            fetchedResources.map(resource => [resource.id, resource])
          ),
        }));
      })
      .catch(error => {
        console.error({
          message: 'Failed to load user message resource metadata',
          error,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [params.namespace_id, params.share_id, resourceIdsKey]);

  const copyHtml = createUserMessageCopyHtml(
    openAIMessage.content || '',
    message.attrs?.tools,
    message.attrs?.enable_thinking,
    tool => t(`chat.tools.${tool}`),
    displayParts,
    t('untitled')
  );
  const displayLines = contentDisplayParts?.some(part => part.type !== 'text')
    ? splitDisplayPartsByLine(contentDisplayParts)
    : undefined;
  const hasDisplayBubble = !!displayLines?.some(line =>
    line.some(part => part.type !== 'text' || part.text.trim())
  );
  const showBubble =
    isEditing ||
    hasDisplayBubble ||
    (!displayLines && !!(openAIMessage.content || '').trim());

  return (
    <div
      className="group relative flex flex-col items-end"
      data-message-id={message.id}
    >
      <UserMessageImages images={images} />
      {showBubble && (
        <div
          className={cn(
            'relative flex w-fit sm:max-w-[75%] flex-col gap-2 rounded-lg px-3 py-2',
            'ml-auto bg-secondary text-secondary-foreground dark:bg-card dark:text-card-foreground'
          )}
        >
          {[MessageStatus.PENDING, MessageStatus.STREAMING].includes(
            message.status
          ) && (
            <span
              className="absolute right-full top-1/2 -translate-y-1/2 mr-2"
              role="status"
              aria-label={t('chat.delivery.sending')}
            >
              <Spinner className="size-4" />
            </span>
          )}
          {isEditing ? (
            <div className="flex flex-col gap-2">
              <Textarea
                value={editedContent}
                readOnly={isSubmittingEdit}
                onChange={e => {
                  draftOwner.current = {};
                  setEditedContent(e.target.value);
                }}
                className="min-h-[100px] resize-y"
                autoFocus
              />
              <div className="flex gap-2 justify-end">
                <Button
                  trackName="chat_message_cancel"
                  size="sm"
                  variant="outline"
                  onClick={handleCancel}
                  disabled={isSubmittingEdit}
                >
                  {t('chat.messages.actions.cancel_edit')}
                </Button>
                <Button
                  data-dialog-values={JSON.stringify({
                    has_value: Boolean(editedContent.trim()),
                  })}
                  trackName="chat_message_save"
                  size="sm"
                  onClick={handleSave}
                  disabled={!editedContent.trim() || isSubmittingEdit}
                >
                  {t(
                    isSubmittingEdit
                      ? 'chat.delivery.sending'
                      : 'chat.messages.actions.save_edit'
                  )}
                </Button>
              </div>
            </div>
          ) : displayLines ? (
            displayLines.map((line, idx) => (
              <span key={idx} className="wrap-break-word wrap-anywhere">
                {line.map((part, partIndex) => {
                  if (part.type === 'text') return part.text;
                  if (part.type === 'tool') {
                    return (
                      <InlineChatToken key={partIndex} icon={part.tool}>
                        {t(`chat.tools.${part.tool}`)}
                      </InlineChatToken>
                    );
                  }
                  if (part.type !== 'resource') return null;
                  const tokenResource =
                    resourceMetaById[part.resource.id] ??
                    resourceMetaFromPrivateSearchResource(part.resource);
                  return (
                    <InlineChatToken
                      key={partIndex}
                      icon="resource"
                      resource={tokenResource}
                      contextType={part.resource.type}
                      resourceId={part.resource.id}
                      href={
                        resourceLinkPrefix
                          ? `${resourceLinkPrefix}/${part.resource.id}`
                          : undefined
                      }
                    >
                      {part.resource.name || t('untitled')}
                    </InlineChatToken>
                  );
                })}
                {idx !== displayLines.length - 1 && <br />}
              </span>
            ))
          ) : (
            lines.map((line, idx) => (
              <span key={idx} className="wrap-break-word wrap-anywhere">
                {splitUserMessageResourceTokens(line, resources).map(
                  (segment, segmentIndex) => {
                    if (segment.type === 'tool') {
                      return (
                        <InlineChatToken key={segmentIndex} icon={segment.tool}>
                          {t(`chat.tools.${segment.tool}`)}
                        </InlineChatToken>
                      );
                    }
                    if (segment.type !== 'resource') {
                      return segment.text;
                    }

                    const tokenResource =
                      resourceMetaById[segment.resource.id] ??
                      resourceMetaFromPrivateSearchResource(segment.resource);
                    return (
                      <InlineChatToken
                        key={segmentIndex}
                        icon="resource"
                        resource={tokenResource}
                        contextType={segment.resource.type}
                        resourceId={segment.resource.id}
                        href={
                          resourceLinkPrefix
                            ? `${resourceLinkPrefix}/${segment.resource.id}`
                            : undefined
                        }
                      >
                        {segment.text || t('untitled')}
                      </InlineChatToken>
                    );
                  }
                )}
                {idx === lines.length - 1 &&
                  toolTokens.map(tool => (
                    <InlineChatToken key={tool} icon={tool}>
                      {t(`chat.tools.${tool}`)}
                    </InlineChatToken>
                  ))}
                {idx !== lines.length - 1 && <br />}
              </span>
            ))
          )}
        </div>
      )}
      {showSelectedResourcesTip && selectedResources && (
        <Tooltip>
          <TooltipTrigger asChild>
            <div className="text-muted-foreground text-xs my-0.5 cursor-default">
              {t('chat.messages.user_context.selected_resources', {
                count: selectedResources.length,
              })}
            </div>
          </TooltipTrigger>
          <TooltipContent>
            {selectedResources.slice(0, 3).map((value, idx) => {
              const label = formatUserContextResourceLabel(
                value,
                resourceNameById,
                t
              );
              return label ? <p key={idx}>{label}</p> : null;
            })}
            {selectedResources.length > 3 && <p>...</p>}
          </TooltipContent>
        </Tooltip>
      )}
      {!hideActions && !message.attrs?.pending_query && (
        <div className="flex items-center gap-1 transition-opacity duration-300 group-hover:duration-75 group-hover:opacity-100 opacity-0">
          <MessageChannelTime channel={channel} time={createdAt} />
          {!isEditing && !isSavedResource && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  trackName="chat_message_edit"
                  size="icon"
                  variant="ghost"
                  className={`${sidebarToolbarIconButtonClassName} size-7`}
                  onClick={handleEditClick}
                >
                  <Pencil className="w-4 h-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>{t('chat.messages.actions.edit')}</p>
              </TooltipContent>
            </Tooltip>
          )}
          <Copy
            content={openAIMessage.content || ''}
            htmlContent={copyHtml}
            tooltip={t('chat.messages.actions.copy_simple')}
            trackName="chat_message_copy"
          />
          {onShare && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  trackName="chat_share_open"
                  aria-label={t('chat.share.action')}
                  className={`${sidebarToolbarIconButtonClassName} size-7`}
                  onClick={() => onShare(message.id)}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  <ShareIcon className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t('chat.share.action')}</TooltipContent>
            </Tooltip>
          )}
          {hasSiblings && (
            <>
              <Button
                trackName="chat_message_navigate"
                size="icon"
                variant="ghost"
                className="p-0 w-4 h-7"
                data-product-button="message_previous"
                onClick={handlePrevious}
                disabled={currentIndex === 0}
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-xs text-muted-foreground min-w-[3ch] text-center">
                {currentIndex + 1}/{siblings.length}
              </span>
              <Button
                trackName="chat_message_navigate"
                size="icon"
                variant="ghost"
                className="p-0 w-4 h-7"
                data-product-button="message_next"
                onClick={handleNext}
                disabled={currentIndex === siblings.length - 1}
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
