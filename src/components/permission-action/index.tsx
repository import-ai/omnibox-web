import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/DropdownMenu';
import { Spinner } from '@/components/ui/Spinner';
import { Permission } from '@/interface';
import { http } from '@/lib/request';
import { trackButtonClick } from '@/lib/trackButtonClick';

import Action, { ActionProps } from './Action';
import { getData, getDisabledPermissions } from './data';

interface IProps extends Omit<ActionProps, 'afterAddon' | 'data' | 'onChange'> {
  user_id: string;
  canRemove?: boolean;
  namespace_id: string;
  resource_id?: string;
  refetch: () => void;
  canNoAccess?: boolean;
  alertWhenDelete?: boolean;
  isOwner?: boolean;
}

export default function PermissionAction(props: IProps) {
  const {
    user_id,
    value,
    disabled,
    namespace_id,
    resource_id,
    className,
    refetch,
    alertWhenDelete,
    canNoAccess = true,
    canRemove = true,
    isOwner = false,
  } = props;
  const data = getData(!canNoAccess);
  const { t } = useTranslation();
  const uid = localStorage.getItem('uid');
  const me = uid === user_id;
  const ownerSelf = me && isOwner;
  const currentPermissionIndex = data.findIndex(item => item.value === value);
  const disabledPermissions = getDisabledPermissions(data, value, ownerSelf);
  const [grant, onGrant] = useState(false);
  const [remove, onRemove] = useState(false);
  const [ownerOnly, setOwnerOnly] = useState(false);
  const [granting] = useState(false);
  const [removeing, onRemoveing] = useState(false);
  const [permissioning, onPermissioning] = useState(false);
  const [permission, onPermission] = useState<Permission>('full_access');
  const basePath = resource_id
    ? `namespaces/${namespace_id}/resources/${resource_id}/permissions/users/${user_id}`
    : `namespaces/${namespace_id}/permissions/users/${user_id}`;
  // Only the owner code is muted; other errors fall through to the
  // global toast instead of being swallowed silently.
  const updatePermission = (permission: Permission) => {
    return http
      .patch(
        basePath,
        { permission },
        { muteCodes: ['owner_full_access_required'] }
      )
      .then(refetch)
      .catch((err: any) => {
        if (err?.response?.data?.code === 'owner_full_access_required') {
          setOwnerOnly(true);
        }
      });
  };
  const removePermission = () => {
    return http.delete(basePath).then(refetch);
  };
  const permissionTrack = resource_id ? 'resource' : 'settings';
  const handleChange = (permission: Permission) => {
    trackButtonClick(`${permissionTrack}_permission_select`, {
      permission,
    });
    if (ownerSelf) {
      const newIndex = data.findIndex(item => item.value === permission);
      if (newIndex > currentPermissionIndex) {
        return;
      }
    }
    if (me) {
      const oldIndex = currentPermissionIndex;
      const newIndex = data.findIndex(item => item.value === permission);
      if (oldIndex < newIndex) {
        onPermission(permission);
        return;
      }
    }
    updatePermission(permission);
  };
  const resetPermission = () => {
    onPermission('full_access');
  };
  const handleCancel = () => {
    trackButtonClick(`${permissionTrack}_permission_cancel`);
    resetPermission();
  };
  const handleOk = () => {
    trackButtonClick(`${permissionTrack}_permission_confirm`);
    onPermissioning(true);
    updatePermission(permission)
      .then(resetPermission)
      .finally(() => {
        onPermissioning(false);
      });
  };
  const handleRemove = () => {
    trackButtonClick(`${permissionTrack}_permission_remove`);
    if (me) {
      onRemove(true);
      return;
    }
    handleRemoveOk();
  };
  const closeRemoveDialog = () => {
    onRemove(false);
  };
  const handleRemoveCancel = () => {
    trackButtonClick(`${permissionTrack}_permission_cancel`);
    closeRemoveDialog();
  };
  const handleGrant = () => {
    onGrant(true);
  };
  const handleGrantOk = () => {
    onGrant(false);
    // onGranting(true);
    // removePermission()
    //   .then(() => {
    //     onGrant(false);
    //   })
    //   .finally(() => {
    //     onGranting(false);
    //   });
  };
  const handleRemoveOk = () => {
    if (alertWhenDelete) {
      closeRemoveDialog();
      handleGrant();
      return;
    }
    onRemoveing(true);
    removePermission()
      .then(closeRemoveDialog)
      .finally(() => {
        onRemoveing(false);
      });
  };

  const removeLabel = t(
    resource_id ? 'permission.remove_resource' : 'permission.remove'
  );
  const removeSelfLabel = t(
    resource_id ? 'permission.remove_self_resource' : 'permission.remove_self'
  );

  return (
    <>
      <Action
        data={data}
        value={value}
        disabled={disabled}
        disabledValues={disabledPermissions}
        className={className}
        outsideCloseTrackName={
          resource_id ? 'resource_overlay_close' : 'settings_overlay_close'
        }
        outsideCloseTarget="permission"
        onChange={handleChange}
        afterAddon={
          !canRemove || canNoAccess ? null : (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onClick={handleRemove}
                disabled={removeing}
                className="cursor-pointer justify-between"
              >
                {removeing && <Spinner />}
                {removeLabel}
              </DropdownMenuItem>
            </>
          )
        }
      />
      <AlertDialog open={permission !== 'full_access'}>
        <AlertDialogContent
          data-product-dialog="permission_demote_dialog"
          data-dialog-params={JSON.stringify({ resource_id, permission })}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t('permission.demote')}</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleCancel}>
              {t('permission.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction disabled={permissioning} onClick={handleOk}>
              {permissioning && <Spinner />}
              {t('permission.ok')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={remove}>
        <AlertDialogContent
          data-product-dialog="permission_remove_dialog"
          data-dialog-params={JSON.stringify({ resource_id })}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{removeSelfLabel}</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleRemoveCancel}>
              {t('permission.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={removeing}
              onClick={handleRemoveOk}
            >
              {removeing && <Spinner />}
              {t('permission.ok')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={ownerOnly}>
        <AlertDialogContent
          data-product-dialog="permission_owner_required_dialog"
          data-dialog-params={JSON.stringify({ resource_id })}
          className="w-[85%] max-w-sm sm:max-w-sm"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('permission.owner_full_access_required')}
            </AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction
              onClick={() => {
                trackButtonClick(`${permissionTrack}_permission_confirm`);
                setOwnerOnly(false);
              }}
            >
              {t('ok')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={grant}>
        <AlertDialogContent
          data-product-dialog="permission_grant_dialog"
          data-dialog-params={JSON.stringify({ resource_id })}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('permission.grant_permission')}
            </AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction
              className="w-full"
              disabled={granting}
              onClick={() => {
                trackButtonClick(`${permissionTrack}_permission_confirm`);
                handleGrantOk();
              }}
            >
              {granting && <Spinner />}
              {t('permission.ok')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
