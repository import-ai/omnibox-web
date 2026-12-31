import { defaultFilter } from 'cmdk';
import { Loader2, Plus } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { type SyntheticEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/Button';
import MultipleSelector, {
  type MultipleSelectorRef,
  type Option,
} from '@/components/multiple-selector';
import { SettingPageButton } from '@/components/omnibox/SettingPageButton';
import { Popover, PopoverAnchor } from '@/components/ui/Popover';
import { Member } from '@/interface';
import isEmail from '@/lib/isEmail';
import { http } from '@/lib/request';

import { memberRecipientLabel } from './memberDisplay';

function keepMemberPickerScroll(event: SyntheticEvent) {
  // The parent dialog locks scrolling outside its DOM tree, including this portal.
  if (!(event.target instanceof Element)) return;
  const region = event.target.closest(
    '[data-slot="command-list"], [data-slot="selected-options"]'
  );
  if (region && region.scrollHeight > region.clientHeight) {
    event.stopPropagation();
  }
}

interface AddMemberProps {
  group_id: string;
  namespace_id: string;
  data: Array<Member>;
  refetch: (added?: Member[]) => void;
}

export default function AddMember(props: AddMemberProps) {
  const { data, namespace_id, group_id, refetch } = props;
  const { t } = useTranslation();
  const [open, onOpen] = useState(false);
  const selectorRef = useRef<MultipleSelectorRef>(null);
  const [loading, onLoading] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [value, onChange] = useState<Array<Option>>([]);
  useEffect(() => {
    onChange(current => {
      if (!current.length) return current;
      const candidates = new Set(data.map(member => member.user_id));
      return current.filter(
        item => isEmail(item.value) || candidates.has(item.value)
      );
    });
  }, [data]);

  const handleAddMember = () => {
    const inviteUsers: Array<string> = [];
    const memberUsers: Array<string> = [];
    value.forEach(item => {
      if (isEmail(item.value)) {
        inviteUsers.push(item.value);
      } else {
        memberUsers.push(item.value);
      }
    });
    if (inviteUsers.length <= 0 && memberUsers.length <= 0) {
      return;
    }
    const actions: Array<Promise<any>> = [];
    if (inviteUsers.length > 0) {
      actions.push(
        http.post('invite', {
          role: 'member',
          groupId: group_id,
          emails: inviteUsers,
          namespace: namespace_id,
          inviteUrl: `${location.origin}/invite/confirm`,
          registerUrl: `${location.origin}/user/accept-invite`,
        })
      );
    }
    if (memberUsers.length > 0) {
      actions.push(
        http
          .post(`/namespaces/${namespace_id}/groups/${group_id}/users`, {
            userIds: memberUsers,
          })
          .then(() => {
            const added = new Set(memberUsers);
            refetch(data.filter(member => added.has(member.user_id)));
          })
      );
    }
    onLoading(true);
    Promise.all(actions)
      .then(() => {
        onOpen(false);
        if (!memberUsers.length) refetch();
        onChange([]);
        inviteUsers.length > 0 &&
          toast.success(t('share.permissions.invite_success'), {
            position: 'bottom-right',
          });
      })
      .finally(() => {
        onLoading(false);
      });
  };
  const handleInputEnter = (e: any) => {
    if (e.key !== 'Enter') {
      return;
    }
    const val = (e.target as HTMLInputElement).value;
    if (!isEmail(val)) {
      return;
    }
    const isExist = value.find(item => item.email === val);
    if (isExist) {
      return;
    }
    onChange([...value, { label: val, value: val }]);
    setInputValue('');
  };

  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverAnchor asChild>
        <div className="w-full">
          <SettingPageButton
            trackName="settings_member_open"
            className="mt-2 w-full"
            onClick={() => onOpen(true)}
          >
            <Plus />
            {t('manage.add_member')}
          </SettingPageButton>
        </div>
      </PopoverAnchor>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          data-product-dialog="member_group_add_people_dialog"
          data-dialog-values={JSON.stringify({
            member_count: value.filter(v => !isEmail(v.value)).length,
            invite_count: value.filter(v => isEmail(v.value)).length,
          })}
          data-dialog-params={JSON.stringify({ group_id })}
          onWheel={keepMemberPickerScroll}
          onTouchMove={keepMemberPickerScroll}
          onOpenAutoFocus={event => {
            const input = selectorRef.current?.input;
            if (!input) return;
            event.preventDefault();
            input.focus({ preventScroll: true });
          }}
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={16}
          data-slot="popover-content"
          className="z-50 w-[85vw] max-w-[360px] rounded-md border-none bg-popover p-0 shadow-none outline-hidden"
        >
          <MultipleSelector
            ref={selectorRef}
            inlineList
            value={value}
            removeTrackName="settings_member_remove"
            clearTrackName="settings_member_delete"
            selectTrackName="settings_member_select"
            hideClearAllButton
            onChange={next => {
              if (next.length > value.length) setInputValue('');
              onChange(next);
            }}
            inputValue={inputValue}
            emptyIndicator={t('manage.no_results')}
            listClassName="scrollbar-thin-visible min-h-11 overscroll-contain pr-1"
            commandProps={{
              shouldFilter: false,
              // Allow up to 6rem of badges, the input and one result before Radix flips.
              className:
                'max-h-[max(12rem,var(--radix-popover-content-available-height))]',
            }}
            options={data
              .map(item => ({
                label: memberRecipientLabel(item),
                value: item.user_id,
              }))
              .filter(
                option =>
                  !inputValue || defaultFilter(option.label, inputValue) > 0
              )}
            inputProps={{
              onValueChange: setInputValue,
              onKeyDown: handleInputEnter,
            }}
            afterAddon={
              <div className="absolute top-1 right-1">
                <Button
                  trackName="settings_member_create"
                  size="sm"
                  disabled={loading}
                  onClick={handleAddMember}
                  className="h-7 w-9"
                >
                  {loading ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    t('manage.add')
                  )}
                </Button>
              </div>
            }
          />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </Popover>
  );
}
