import { ExternalLink, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { StopIcon } from '@/assets/icons/StopIcon';
import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/tooltip';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Spinner } from '@/components/ui/Spinner';
import { Task } from '@/interface.ts';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';

export interface TaskActionsProps {
  task: Task;
  namespaceId: string;
  onTaskUpdated: () => void;
}

export function TaskActions({
  task,
  namespaceId,
  onTaskUpdated,
}: TaskActionsProps) {
  const { t } = useTranslation();
  const [isLoading, setIsLoading] = useState(false);

  const canCancel = task.can_cancel;
  const canRerun = task.can_rerun;
  const canRedirect = task.can_redirect;

  const handleCancel = async () => {
    setIsLoading(true);
    try {
      await http.patch(`/namespaces/${namespaceId}/tasks/${task.id}/cancel`);
      toast.success(t('tasks.cancel_success'));
      onTaskUpdated();
    } catch (error) {
      toast.error(t('tasks.cancel_error'));
      console.error('Cancel task error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRerun = async () => {
    setIsLoading(true);
    try {
      await http.post(`/namespaces/${namespaceId}/tasks/${task.id}/rerun`);
      toast.success(t('tasks.rerun_success'));
      onTaskUpdated();
    } catch (error) {
      toast.error(t('tasks.rerun_error'));
      console.error('Rerun task error:', error);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex items-center gap-2.5">
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            {canRedirect && task.attrs?.resource_id ? (
              <Link
                data-dialog-button="task_resource"
                data-product-value={task.attrs.resource_id}
                to={`/${namespaceId}/${task.attrs.resource_id}`}
                reloadDocument
                className={cn(
                  sidebarToolbarIconButtonClassName,
                  'flex items-center justify-center'
                )}
              >
                <ExternalLink className="size-4" />
              </Link>
            ) : (
              <span className="flex cursor-not-allowed items-center justify-center opacity-40">
                <ExternalLink className="size-4 text-muted-foreground" />
              </span>
            )}
          </TooltipTrigger>
          <TooltipContent side="top">{t('tasks.view_resource')}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <AlertDialog>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <AlertDialogTrigger asChild>
                <button
                  onClick={() => trackButtonClick('settings_task_cancel')}
                  disabled={isLoading || !canCancel}
                  className={cn(
                    sidebarToolbarIconButtonClassName,
                    'flex items-center justify-center disabled:opacity-40',
                    !canCancel && 'cursor-not-allowed opacity-40'
                  )}
                >
                  <StopIcon className="size-3.5" />
                </button>
              </AlertDialogTrigger>
            </TooltipTrigger>
            <TooltipContent side="top">{t('cancel')}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <AlertDialogContent
          data-product-dialog="task_cancel_dialog"
          data-dialog-params={JSON.stringify({ task_id: task.id })}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('tasks.confirm_cancel_title')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('tasks.confirm_cancel_description')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="cancel-btn-outline"
              onClick={() => trackButtonClick('settings_task_close')}
            >
              {t('tasks.continue_running')}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isLoading}
              onClick={() => {
                trackButtonClick('settings_task_confirm');
                handleCancel();
              }}
            >
              {isLoading && <Spinner className="mr-2" />}
              {t('tasks.confirm_cancel')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={event => {
                trackButtonClick('settings_task_retry');
                const handleClick = canRerun ? handleRerun : undefined;
                if (typeof handleClick === 'function') {
                  (handleClick as (value?: typeof event) => void)(event);
                }
              }}
              disabled={isLoading || !canRerun}
              className={cn(
                sidebarToolbarIconButtonClassName,
                'flex items-center justify-center disabled:opacity-40',
                !canRerun && 'cursor-not-allowed opacity-40'
              )}
            >
              <RefreshCw className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="top">{t('common.retry')}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    </div>
  );
}
