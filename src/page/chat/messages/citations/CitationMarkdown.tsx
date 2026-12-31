import '@/styles/github-markdown.css';
import 'katex/dist/katex.min.css';

import { format } from 'date-fns';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import Markdown, { ExtraProps } from 'react-markdown';
import SyntaxHighlighter from 'react-syntax-highlighter';
import {
  a11yDark,
  a11yLight,
} from 'react-syntax-highlighter/dist/esm/styles/hljs';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

import { ShareIcon } from '@/assets/icons/ShareIcon';
import { Button } from '@/components/Button';
import Copy from '@/components/copy';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
import { useIsMobile } from '@/hooks/useMobile';
import useTheme from '@/hooks/useTheme.ts';
import Save from '@/page/chat/components/SaveMain';
import { Citation, MessageStatus } from '@/page/chat/core/types/chatResponse';
import type { ConversationDetail } from '@/page/chat/core/types/conversation';
import { AnswerFeedbackButtons } from '@/page/chat/messages/AnswerFeedbackButtons';
import { withoutMarkdownImages } from '@/page/chat/messages/chatImageMarkdown';
import { ChatMarkdownImage } from '@/page/chat/messages/ChatMarkdownImage';
import {
  citationUrlTransform,
  copyPreprocess,
  replaceCiteTag,
  trimIncompletedCitation,
} from '@/page/chat/messages/citations/citationUtils';
import { markdownImageGallery } from '@/page/chat/messages/markdownImageGallery';
import { MessageChannelTime } from '@/page/chat/messages/role/MessageChannelTime';
import { useShareChatOnly } from '@/page/share/ShareChatOnlyContext';

import { CitationContext, MarkdownAnchor } from './CitationMarkdownAnchor';

function MarkdownTable({
  children,
  ...props
}: React.ComponentProps<'table'> & ExtraProps) {
  const isMobile = useIsMobile();
  return (
    <div
      className="overflow-x-auto"
      style={isMobile ? { width: 'calc(100vw - 2rem)' } : { width: '100%' }}
    >
      <table {...props} style={{ maxWidth: 'max-content' }}>
        {children}
      </table>
    </div>
  );
}

const answerRemarkPlugins = [remarkGfm, remarkMath];
const answerMarkdownParser = unified()
  .use(remarkParse)
  .use(answerRemarkPlugins);

type BodyNode = {
  type: string;
  value?: string;
  children?: BodyNode[];
};

function hasVisibleAnswerBody(node: BodyNode): boolean {
  if (node.type === 'image' || node.type === 'imageReference') return true;
  if (node.value?.replace(/[\s\u200B-\u200D\u2060\uFEFF]/gu, '')) return true;
  return node.children?.some(hasVisibleAnswerBody) ?? false;
}

interface IProps {
  content: string;
  citations: Citation[];
  status: MessageStatus;
  stoppedAnswer?: boolean;
  conversation: ConversationDetail;
  messageId: string;
  onRegenerate: (messageId: string) => void;
  regenerateDisabled?: boolean;
  regenerating?: boolean;
  hasSiblings?: boolean;
  currentIndex?: number;
  siblingsLength?: number;
  onPrevious?: () => void;
  onNext?: () => void;
  createdAt?: string;
  channel?: string;
  isLastMessage: boolean;
  hideActions?: boolean;
  onShare?: (messageId: string) => void;
}

export function CitationMarkdown(props: IProps) {
  const {
    content,
    status,
    stoppedAnswer = false,
    citations,
    conversation,
    messageId,
    onRegenerate,
    regenerateDisabled = false,
    regenerating = false,
    hasSiblings,
    currentIndex,
    siblingsLength,
    onPrevious,
    onNext,
    createdAt,
    channel,
    isLastMessage,
    hideActions = false,
    onShare,
  } = props;
  const { theme } = useTheme();
  const isMobile = useIsMobile();
  const { t } = useTranslation();
  const chatOnly = useShareChatOnly();
  const removeGeneratedCite =
    import.meta.env.VITE_REMOVE_GENERATED_CITE?.toLowerCase() !== 'false';
  const cleanedContent = stoppedAnswer
    ? content
    : trimIncompletedCitation(content);
  const replacedContent = replaceCiteTag(
    cleanedContent,
    removeGeneratedCite,
    Math.max(
      0,
      ...citations.map((citation, index) => (citation.index ?? index) + 1)
    )
  );
  // Copying and saving must match what the page shows: a chat-only share
  // renders no citation, so the markdown carries neither the footnote markers
  // nor the "[n]: url" footer that would name the hidden resources.
  const copyContent = copyPreprocess(
    chatOnly ? withoutMarkdownImages(content) : content,
    chatOnly ? [] : citations
  );
  const showContentActions =
    !stoppedAnswer ||
    (!hideActions &&
      hasVisibleAnswerBody(
        answerMarkdownParser.parse(
          chatOnly ? withoutMarkdownImages(replacedContent) : replacedContent
        )
      ));
  const showActions =
    !hideActions &&
    (stoppedAnswer ||
      ![MessageStatus.PENDING, MessageStatus.STREAMING].includes(status));
  const createdAtLabel = createdAt
    ? format(new Date(createdAt), 'yyyy-MM-dd HH:mm:ss')
    : null;

  const components = {
    img: ChatMarkdownImage,
    a: MarkdownAnchor,
    table: MarkdownTable,
    code({
      children,
      className,
      ...props
    }: React.ComponentProps<'code'> & ExtraProps) {
      const match = /language-(\w+)/.exec(className || '');
      return match ? (
        <div className="overflow-x-auto max-w-full md:text-sm text-xs">
          <SyntaxHighlighter
            PreTag="div"
            language={match[1]}
            style={theme.content === 'dark' ? a11yDark : a11yLight}
            showLineNumbers={!isMobile}
            customStyle={{
              background: 'transparent',
              whiteSpace: isMobile ? 'pre-wrap' : 'pre',
              wordBreak: isMobile ? 'break-all' : 'normal',
            }}
            wrapLongLines={isMobile}
          >
            {String(children).replace(/\n$/, '')}
          </SyntaxHighlighter>
        </div>
      ) : (
        <code {...props} className={className}>
          {children}
        </code>
      );
    },
  };

  return (
    <div
      className="group markdown-body reset-list"
      style={{ background: 'transparent' }}
    >
      {replacedContent && (
        <CitationContext.Provider value={citations}>
          <Markdown
            remarkPlugins={answerRemarkPlugins}
            rehypePlugins={[rehypeKatex, markdownImageGallery]}
            components={components}
            urlTransform={citationUrlTransform}
          >
            {replacedContent}
          </Markdown>
        </CitationContext.Provider>
      )}
      {showActions && (
        <div
          className={`flex flex-wrap items-center gap-1 ml-[-6px] ${replacedContent ? 'mt-[-10px]' : ''} ${
            isLastMessage
              ? ''
              : 'transition-opacity duration-300 group-hover:duration-75 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 opacity-0'
          }`}
        >
          {hasSiblings && (
            <>
              <Button
                trackName="chat_citation_navigate"
                size="icon"
                variant="ghost"
                className="p-0 w-4 h-7"
                data-product-button="message_previous"
                onClick={onPrevious}
                disabled={currentIndex === 0}
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-xs text-muted-foreground min-w-[3ch] text-center">
                {(currentIndex ?? 0) + 1}/{siblingsLength}
              </span>
              <Button
                trackName="chat_citation_navigate"
                size="icon"
                variant="ghost"
                className="p-0 w-4 h-7"
                data-product-button="message_next"
                onClick={onNext}
                disabled={currentIndex === (siblingsLength ?? 1) - 1}
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
            </>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                trackName="chat_message_retry"
                aria-label={t('chat.messages.actions.regenerate')}
                size="icon"
                variant="ghost"
                className={`${sidebarToolbarIconButtonClassName} size-7`}
                disabled={regenerateDisabled}
                onClick={() => onRegenerate(messageId)}
              >
                <RefreshCw
                  className={`w-4 h-4 ${regenerating ? 'animate-spin' : ''}`}
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>{t('chat.messages.actions.regenerate')}</p>
            </TooltipContent>
          </Tooltip>
          {showContentActions && (
            <>
              <Copy content={copyContent} trackName="chat_message_copy" />
              <Save conversation={conversation} content={copyContent} />
            </>
          )}
          {!stoppedAnswer && status === MessageStatus.SUCCESS && (
            <AnswerFeedbackButtons messageId={messageId} />
          )}
          {showContentActions && onShare && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  trackName="chat_share_open"
                  aria-label={t('chat.share.action')}
                  className={`${sidebarToolbarIconButtonClassName} size-7`}
                  onClick={() => onShare(messageId)}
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
          <MessageChannelTime
            channel={channel}
            className="opacity-0 transition-opacity duration-300 group-hover:duration-75 group-hover:opacity-100"
            time={createdAtLabel}
          />
        </div>
      )}
    </div>
  );
}
