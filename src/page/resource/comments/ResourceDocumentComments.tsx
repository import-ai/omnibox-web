import { Check, Link2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/Button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
import { beginCommentActivation } from '@/lib/behaviorRequest';
import { trackInputActivation } from '@/lib/behaviorTracking';
import {
  discardResourceDraft,
  startResourceDraft,
} from '@/lib/resourceBusinessEvents';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';

import { ResourceCommentInput } from './ResourceCommentInput';
import { ResourceCommentItem } from './ResourceCommentItem';
import type { ResourceCommentsController } from './useResourceComments';

export function ResourceDocumentComments({
  controller,
  wide = false,
}: {
  controller: ResourceCommentsController;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  const draft = controller.documentDraft;
  const hasDraft = draft.hasDraft || draft.uploading;
  const submit = async () => {
    if (!controller.documentSubmitting && !draft.uploading && draft.hasDraft)
      await controller.submitDocumentDraft();
  };
  return (
    <section
      className={cn(
        'resource-document-comments resource-comments-panel resource-readonly-page-header',
        wide && 'resource-readonly-page-header--wide'
      )}
      aria-label={t('resource_comments.document_title')}
    >
      <div
        data-resource-body-end={
          controller.documentThreads.length === 0 || undefined
        }
        className={'resource-document-comments__boundary'}
        aria-hidden
      />
      {controller.documentThreads.length > 0 ? (
        <>
          <h1
            data-resource-body-end
            className={'resource-document-comments__title'}
          >
            {t('resource_comments.document_title')}
          </h1>
          <div className={'resource-document-comments__list'}>
            {controller.documentThreads.map(thread => (
              <article
                key={thread.id}
                data-document-comment-id={thread.id}
                className={'resource-document-comment'}
              >
                {thread.comments.map((comment, index) => (
                  <ResourceCommentItem
                    key={comment.id}
                    comment={comment}
                    threadId={thread.id}
                    threadResolved={false}
                    controller={controller}
                    leadingActions={
                      index === 0 ? (
                        <>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type={'button'}
                                className={'omnibox-comment-message__action'}
                                aria-label={t(
                                  'resource_comments.copy_thread_link'
                                )}
                                disabled={controller.submitting}
                                onClick={event => {
                                  trackButtonClick('resource_comment_copy');
                                  const handleClick = (
                                    event: React.MouseEvent<HTMLButtonElement>
                                  ) => {
                                    event.stopPropagation();
                                    const url = new URL(window.location.href);
                                    url.hash = 'comment-' + thread.id;
                                    navigator.clipboard
                                      ?.writeText(url.toString())
                                      .then(() =>
                                        toast(t('actions.copy_link_success'), {
                                          position: 'bottom-right',
                                        })
                                      )
                                      .catch(() => undefined);
                                  };
                                  if (typeof handleClick === 'function') {
                                    (
                                      handleClick as (
                                        value?: typeof event
                                      ) => void
                                    )(event);
                                  }
                                }}
                              >
                                <Link2 aria-hidden />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>
                              {t('resource_comments.copy_thread_link')}
                            </TooltipContent>
                          </Tooltip>
                          {controller.canModerateThread(thread) ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type={'button'}
                                  className={'omnibox-comment-message__action'}
                                  aria-label={t(
                                    'resource_comments.resolve_and_hide'
                                  )}
                                  disabled={controller.submitting}
                                  onClick={event => {
                                    trackButtonClick(
                                      'resource_comment_confirm'
                                    );
                                    const handleClick = (
                                      event: React.MouseEvent<HTMLButtonElement>
                                    ) => {
                                      event.stopPropagation();
                                      controller
                                        .setThreadResolved(thread.id, true)
                                        .catch(() => undefined);
                                    };
                                    if (typeof handleClick === 'function') {
                                      (
                                        handleClick as (
                                          value?: typeof event
                                        ) => void
                                      )(event);
                                    }
                                  }}
                                >
                                  <Check aria-hidden />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {t('resource_comments.resolve_and_hide')}
                              </TooltipContent>
                            </Tooltip>
                          ) : null}
                        </>
                      ) : undefined
                    }
                  />
                ))}
              </article>
            ))}
          </div>
          {controller.documentHasMore ? (
            <Button
              trackName="resource_comment_navigate"
              type={'button'}
              variant={'outline'}
              disabled={controller.documentLoadingMore}
              className={'my-3'}
              onClick={() => {
                controller.loadMoreDocumentThreads().catch(() => undefined);
              }}
            >
              {t('resource_comments.load_more')}
            </Button>
          ) : null}
        </>
      ) : null}
      {controller.canComment ? (
        <div
          className={
            'omnibox-comment-surface resource-document-comments__composer'
          }
        >
          <form
            onInputCapture={() =>
              startResourceDraft(controller.resourceId, 'document')
            }
            onFocusCapture={event => {
              if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                beginCommentActivation(
                  controller.resourceId,
                  'document_comment'
                );
                trackInputActivation('document_comment', {
                  resource_id: controller.resourceId,
                });
              }
            }}
            className={'omnibox-comment-composer'}
            data-has-draft={hasDraft ? '' : undefined}
            onSubmit={event => {
              event.preventDefault();
              submit().catch(() => undefined);
            }}
          >
            <ResourceCommentInput
              draft={draft}
              disabled={controller.documentSubmitting}
              onSubmit={submit}
            />
            {hasDraft ? (
              <div className={'omnibox-comment-composer__actions'}>
                <Button
                  trackName="resource_comment_cancel"
                  type={'button'}
                  size={'sm'}
                  variant={'outline'}
                  data-comment-cancel
                  disabled={controller.documentSubmitting}
                  onClick={() => {
                    discardResourceDraft(controller.resourceId, 'document');
                    draft.clear();
                  }}
                >
                  {t('resource_comments.cancel')}
                </Button>
                <Button
                  trackName="resource_comment_submit"
                  type={'submit'}
                  size={'sm'}
                  className={'omnibox-comment-submit'}
                  disabled={
                    controller.documentSubmitting ||
                    draft.uploading ||
                    !draft.hasDraft
                  }
                >
                  {t('resource_comments.comment')}
                </Button>
              </div>
            ) : null}
          </form>
        </div>
      ) : null}
    </section>
  );
}
