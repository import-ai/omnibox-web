import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';

import { useFeedbackButtons } from '../conversation/answerFeedback';

export function AnswerFeedbackButtons({ messageId }: { messageId: string }) {
  const feedback = useFeedbackButtons(messageId);
  const { t } = useTranslation();
  if (!feedback) return null;
  return (
    <div
      className="flex items-center gap-1"
      data-business-target="answer_feedback_entry"
      data-feedback-message={messageId}
    >
      {(['like', 'dislike'] as const).map(choice => {
        const pressed = feedback.state === choice;
        const label = t(
          `chat.messages.actions.${pressed ? 'undo_' : ''}${choice}`
        );
        const Icon = choice === 'like' ? ThumbsUp : ThumbsDown;
        return (
          <Tooltip key={choice}>
            <TooltipTrigger asChild>
              <Button
                aria-label={label}
                aria-pressed={pressed}
                className={`${sidebarToolbarIconButtonClassName} size-7`}
                onClick={event =>
                  feedback.toggle(
                    choice,
                    event.currentTarget.parentElement?.dataset.exposureId
                  )
                }
                size="icon"
                type="button"
                variant="ghost"
              >
                <Icon
                  aria-hidden="true"
                  className="size-4 text-neutral-500 dark:text-neutral-400"
                  fill={pressed ? 'currentColor' : 'none'}
                />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
