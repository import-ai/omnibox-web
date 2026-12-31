import copy from 'copy-to-clipboard';
import { ChevronRight, Copy, Pencil, Trash } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { sidebarToolbarIconButtonClassName } from '@/components/omnibox/IconButton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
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
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/Collapsible';
import { Switch } from '@/components/ui/Switch';
import { TableCell, TableRow } from '@/components/ui/Table';
import { usePublicSiteOrigin } from '@/hooks/publicSiteContext';
import { Group, Member } from '@/interface';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';

import { useSettingsToast } from '../../../SettingsToastProvider';
import DataGroupUser from './GroupDataUser';
import useGroupUser from './useGroupUser';

interface GroupProps extends Group {
  member: Array<Member>;
  onEdit: (id: string, title: string) => void;
  refetch: () => void;
  namespace_id: string;
}

export default function GroupData(props: GroupProps) {
  const { id, title, member, namespace_id, refetch, invitation_id, onEdit } =
    props;
  const { t } = useTranslation();
  const { showToast } = useSettingsToast();
  const publicSiteOrigin = usePublicSiteOrigin();
  const [fold, onFold] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const {
    groupUserData,
    groupUsersReady,
    loadError,
    onRemove,
    groupUserRefetch,
  } = useGroupUser({
    group_id: id,
    namespace_id,
  });

  const handleCopyLink = () => {
    if (!invitation_id) return;
    if (!publicSiteOrigin) {
      showToast(t('share.share.url_unavailable'), 'error');
      return;
    }
    try {
      const success = copy(
        `${publicSiteOrigin}/invite/${namespace_id}/${invitation_id}`,
        { format: 'text/plain' }
      );
      if (success) {
        showToast(t('actions.copy_link_success'), 'success');
      } else {
        showToast(t('actions.copy_link_failed'), 'error');
      }
    } catch {
      showToast(t('actions.copy_link_failed'), 'error');
    }
  };

  const handleDelete = () => {
    setDeleting(true);
    http
      .delete(`/namespaces/${namespace_id}/groups/${id}`)
      .then(() => {
        refetch();
      })
      .finally(() => {
        setDeleting(false);
      });
  };

  const handleCheckedChange = (checked: boolean) => {
    if (loading) {
      return;
    }
    trackButtonClick('settings_invitation_toggle', { enabled: checked });
    setLoading(true);
    if (checked) {
      http
        .post(`/namespaces/${namespace_id}/invitations`, {
          groupId: id,
        })
        .then(refetch)
        .finally(() => {
          setLoading(false);
        });
    } else {
      http
        .delete(`/namespaces/${namespace_id}/invitations/${invitation_id}`)
        .then(refetch)
        .finally(() => {
          setLoading(false);
        });
    }
  };

  return (
    <Collapsible open={fold} onOpenChange={onFold} asChild>
      <tbody>
        <TableRow>
          <TableCell>
            <div className="flex items-center">
              <CollapsibleTrigger asChild>
                <button
                  onClick={() => trackButtonClick('settings_group_toggle')}
                  type="button"
                  className="mr-2"
                  aria-label={title}
                >
                  <ChevronRight
                    className={`size-4 transition-transform ${fold ? 'rotate-90' : ''}`}
                  />
                </button>
              </CollapsibleTrigger>
              <div className="min-w-0 flex-1">
                <span className="block truncate text-sm">{title}</span>
              </div>
            </div>
          </TableCell>
          <TableCell>
            <span className="text-sm text-muted-foreground">
              {t('manage.member_count', { size: groupUserData.length })}
            </span>
          </TableCell>
          <TableCell className="text-center">
            <Switch
              checked={Boolean(invitation_id)}
              onCheckedChange={handleCheckedChange}
            />
          </TableCell>
          <TableCell>
            <div className="flex items-center justify-end gap-2">
              {/* Copy link - always reserve space, only show icon when invitation is enabled */}
              <div className="w-4">
                {invitation_id && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={event => {
                          trackButtonClick('settings_group_copy');
                          const handleClick = handleCopyLink;
                          if (typeof handleClick === 'function') {
                            (handleClick as (value?: typeof event) => void)(
                              event
                            );
                          }
                        }}
                        className={cn(
                          sidebarToolbarIconButtonClassName,
                          'flex items-center justify-center'
                        )}
                      >
                        <Copy className="size-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      {t('actions.copy_link')}
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>

              {/* Edit */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={event => {
                      trackButtonClick('settings_group_edit');
                      const handleClick = () => onEdit(id, title);
                      if (typeof handleClick === 'function') {
                        (handleClick as (value?: typeof event) => void)(event);
                      }
                    }}
                    className={cn(
                      sidebarToolbarIconButtonClassName,
                      'flex items-center justify-center'
                    )}
                  >
                    <Pencil className="size-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">{t('edit')}</TooltipContent>
              </Tooltip>

              {/* Delete */}
              <AlertDialog>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <AlertDialogTrigger asChild>
                      <button
                        onClick={() => trackButtonClick('settings_group_open')}
                        className={cn(
                          sidebarToolbarIconButtonClassName,
                          'flex items-center justify-center hover:text-destructive'
                        )}
                      >
                        <Trash className="size-4" />
                      </button>
                    </AlertDialogTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="top">{t('delete')}</TooltipContent>
                </Tooltip>
                <AlertDialogContent
                  data-product-dialog="member_group_delete_dialog"
                  data-dialog-params={JSON.stringify({ group_id: id })}
                >
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      {t('manage.remove_title')}
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      {t('manage.remove_desc')}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel
                      className="cancel-btn-outline"
                      onClick={() => trackButtonClick('settings_group_cancel')}
                    >
                      {t('cancel')}
                    </AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={deleting}
                      onClick={() => {
                        trackButtonClick('settings_group_confirm');
                        handleDelete();
                      }}
                    >
                      {t('ok')}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </TableCell>
        </TableRow>
        <CollapsibleContent asChild>
          <TableRow>
            <TableCell colSpan={4}>
              {loadError && !groupUsersReady && (
                <button
                  type="button"
                  className="text-sm text-primary hover:underline"
                  onClick={() => groupUserRefetch()}
                >
                  {t('common.retry')}
                </button>
              )}
              {groupUsersReady && (
                <DataGroupUser
                  group_id={id}
                  member={member}
                  onRemove={onRemove}
                  groupUserData={groupUserData}
                  groupUserRefetch={groupUserRefetch}
                  namespace_id={namespace_id}
                />
              )}
            </TableCell>
          </TableRow>
        </CollapsibleContent>
      </tbody>
    </Collapsible>
  );
}
