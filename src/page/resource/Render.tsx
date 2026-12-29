import '@import-ai/omnibox-editor/style.css';
import './resourceEditor.css';

import {
  contentToTiptapJson,
  OmniboxEditor,
  type TiptapJsonContent,
} from '@import-ai/omnibox-editor';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { ImagePreviewDialog } from '@/components/ImagePreviewDialog';
import { Button } from '@/components/ui/button';
import useTheme from '@/hooks/useTheme';
import { Resource, SharedResource } from '@/interface';
import { cn } from '@/lib/utils';
import {
  OMNIBOX_EDITOR_CONTENT_WIDTH,
  OMNIBOX_EDITOR_WIDE_CONTENT_WIDTH,
} from '@/page/resource/editor/const';
import { miniProgramEditorProps } from '@/page/resource/editor/MiniProgramEmbed';
import { normalizeResourceEditorContent } from '@/page/resource/editor/normalizeResourceEditorContent';
import { MentionHoverCard } from '@/page/resource/MentionHoverCard';
import { resolveMentionLabels } from '@/page/resource/mentionLabels';
import { useMentionUsers } from '@/page/resource/useMentionUsers';

import { ImageCommentButton } from './comments/ImageCommentButton';
import { ResourceCommentsSheet } from './comments/ResourceCommentsSheet';
import { ResourceDocumentComments } from './comments/ResourceDocumentComments';
import {
  type ResourceCommentsController,
  useResourceComments,
} from './comments/useResourceComments';
import { useEditorButtonTracking } from './editor/useEditorButtonTracking';
import { parseScrollToLine } from './scrollToLine';
import { rewriteShareAttachmentUrls } from './shareAttachmentUrls';
import { useResourceImageFailures } from './useResourceImageFailures';
import { useResourceImagePreview } from './useResourceImagePreview';
import { isFolderLikeResourceType } from './useResourcePaneLayout';
import { embedImage, getReadonlyResourceEditorKey } from './utils';

interface IProps {
  comments?: ResourceCommentsController;
  commentsDisabled?: boolean;
  resource: Resource | SharedResource;
  namespaceId?: string;
  shareId?: string;
  showToc?: boolean;
  scrollToLine?: number;
  wide?: boolean;
  linkBase?: string;
  style?: React.CSSProperties;
}

type ResourceOmniboxEditorProps = Omit<
  React.ComponentProps<typeof OmniboxEditor>,
  'content'
> & {
  content?: string | TiptapJsonContent;
  locale?: string;
  theme?: 'light' | 'dark';
};

const ResourceOmniboxEditor =
  OmniboxEditor as React.ComponentType<ResourceOmniboxEditorProps>;

function getResourceEditorContent(
  resource: Resource | SharedResource,
  linkBase?: string,
  namesById: Record<string, string> = {},
  shareId?: string
): TiptapJsonContent {
  const content = normalizeResourceEditorContent(
    contentToTiptapJson(resolveMentionLabels(embedImage(resource), namesById), {
      linkBase,
    })
  );
  if (!shareId) return content;
  return rewriteShareAttachmentUrls(content, shareId, resource.id);
}

interface OmniboxRenderProps extends IProps {
  comments: ResourceCommentsController;
}

function OmniboxRender(props: OmniboxRenderProps) {
  const {
    resource,
    comments,
    namespaceId,
    shareId,
    linkBase,
    scrollToLine: requestedLine,
    showToc = true,
    style,
    wide = false,
  } = props;
  const { i18n, t } = useTranslation();
  const { theme } = useTheme();
  const {
    mentionUsers,
    membersById,
    namesById: activeNames,
    ready,
  } = useMentionUsers(namespaceId);
  const namesById = useMemo(
    () => ({
      ...resource.mention_display_names,
      ...comments.mentionDisplayNames,
      ...activeNames,
    }),
    [resource.mention_display_names, comments.mentionDisplayNames, activeNames]
  );
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const search = searchParams.get('query');
  const [isScrollLineVisible, setIsScrollLineVisible] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);
  useEditorButtonTracking(containerRef, i18n.language, false);
  const { failedImageCount, retryFailedImages } = useResourceImageFailures(
    containerRef,
    t('chat.image.load_failed'),
    `${shareId ?? ''}:${getReadonlyResourceEditorKey(resource)}`
  );
  const { registerImagePreview, imagePreviewProps } = useResourceImagePreview(
    `read:${namespaceId ?? ''}:${getReadonlyResourceEditorKey(resource)}`,
    containerRef,
    {
      scopedShare: !!shareId,
    }
  );
  const handleEditorReady = useCallback(
    (editor: Parameters<typeof registerImagePreview>[0]) => {
      registerImagePreview(editor);
      if (!props.commentsDisabled) comments.registerEditor(editor);
    },
    [registerImagePreview, props.commentsDisabled, comments.registerEditor]
  );
  const content = useMemo(
    () => getResourceEditorContent(resource, linkBase, namesById, shareId),
    [namesById, linkBase, resource, shareId]
  );
  const targetScrollToLine = requestedLine ?? parseScrollToLine(location.hash);
  const scrollToLine = isScrollLineVisible ? targetScrollToLine : undefined;

  const handleCodeBlockCopy = useCallback(() => {
    toast.success(t('actions.copy_content_success'), {
      position: 'bottom-right',
    });
  }, [t]);

  useEffect(() => {
    setIsScrollLineVisible(true);
  }, [targetScrollToLine]);

  useEffect(() => {
    if (!isScrollLineVisible) {
      return;
    }

    const handleDocumentClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) {
        return;
      }

      const highlightedElement = containerRef.current?.querySelector(
        '[data-scroll-line-highlight="true"]'
      );
      if (!highlightedElement) {
        return;
      }

      const highlightedBlock = highlightedElement.closest(
        '.tiptap.ProseMirror > *'
      );
      if (highlightedBlock?.contains(event.target)) {
        return;
      }

      setIsScrollLineVisible(false);
    };

    document.addEventListener('click', handleDocumentClick, true);
    return () => {
      document.removeEventListener('click', handleDocumentClick, true);
    };
  }, [isScrollLineVisible]);

  const editorClassName = cn(
    'resource-readonly-editor',
    props.commentsDisabled && 'pb-[30vh]',
    !isScrollLineVisible && 'resource-readonly-editor--scroll-line-dismissed',
    wide && 'resource-readonly-editor--wide'
  );

  if (!ready) {
    return <div ref={containerRef} style={style} className={editorClassName} />;
  }

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      style={style}
      className={editorClassName}
    >
      <ImagePreviewDialog entry="resource" {...imagePreviewProps} />
      {failedImageCount > 0 ? (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-muted-foreground"
        >
          <span>{t('chat.image.load_failed')}</span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            data-product-button="image_retry"
            onClick={retryFailedImages}
          >
            {t('actions.retry')}
          </Button>
        </div>
      ) : null}
      {props.commentsDisabled ? null : (
        <ImageCommentButton controller={comments} />
      )}
      <ResourceOmniboxEditor
        {...miniProgramEditorProps(resource, t)}
        key={getReadonlyResourceEditorKey(resource)}
        editable={false}
        content={content}
        mentionUsers={mentionUsers}
        linkBase={linkBase}
        locale={i18n.language}
        theme={theme.content}
        variant="embedded"
        contentWidth={
          wide
            ? OMNIBOX_EDITOR_WIDE_CONTENT_WIDTH
            : OMNIBOX_EDITOR_CONTENT_WIDTH
        }
        showHeader={false}
        showToc={showToc}
        searchTerm={search ?? undefined}
        scrollToLine={scrollToLine}
        comments={props.commentsDisabled ? undefined : comments.commentsConfig}
        onReady={handleEditorReady}
        onCodeBlockCopy={handleCodeBlockCopy}
        scrollToLineContent={embedImage(resource)}
      />
      <MentionHoverCard containerRef={containerRef} membersById={membersById} />
    </div>
  );
}

function StandaloneOmniboxRender(props: IProps) {
  const { namespaceId = '', resource } = props;
  const commentsEnabled =
    !!namespaceId &&
    !props.commentsDisabled &&
    !isFolderLikeResourceType(resource.resource_type);
  const comments = useResourceComments({
    namespaceId,
    resource,
    enabled: commentsEnabled,
  });

  return (
    <>
      <div data-resource-export-content>
        <OmniboxRender
          {...props}
          commentsDisabled={!commentsEnabled}
          comments={comments}
        />
      </div>
      {commentsEnabled ? (
        <ResourceDocumentComments controller={comments} wide={props.wide} />
      ) : null}
      {commentsEnabled ? <ResourceCommentsSheet controller={comments} /> : null}
    </>
  );
}

export default function Render(props: IProps) {
  return props.comments ? (
    <OmniboxRender {...props} comments={props.comments} />
  ) : (
    <StandaloneOmniboxRender {...props} />
  );
}
