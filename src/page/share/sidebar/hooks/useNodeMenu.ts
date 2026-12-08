import { MessageSquarePlus, MessageSquareQuote } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { trackProductAction } from '@/lib/buttonInteraction';
import { trackButtonClick } from '@/lib/trackButtonClick';

import type { UseNodeActionsReturn } from './useNodeActions';

export type CreateFolderMode = 'direct' | 'dialog';

export interface MenuItem {
  key: string;
  icon?: React.ComponentType<{ className?: string }>;
  label?: string;
  separator?: boolean;
  destructive?: boolean;
  onClick?: () => void;
  onSelect?: () => void;
}

export function useNodeMenu(actions: UseNodeActionsReturn): MenuItem[] {
  const { t } = useTranslation();
  const { node } = actions;

  const menuItems = useMemo(() => {
    if (!node) return [];
    return buildAddToChatItems(actions, t).map(item => {
      if (item.separator || !item.onClick) return item;
      const onClick = item.onClick;
      return {
        ...item,
        onClick: () => {
          trackProductAction('share_chat_select', {
            item: item.key,
            id: node.id,
          });
          trackButtonClick('share_chat_select', { item: item.key });
          onClick();
        },
      };
    });
  }, [actions, t, node]);

  return menuItems;
}

function buildAddToChatItems(
  actions: UseNodeActionsReturn,
  t: (key: string) => string
): MenuItem[] {
  const { node } = actions;

  if (!node) return [];

  if (
    node.resourceType === 'folder' ||
    node.resourceType === 'smart_folder' ||
    node.resourceType === 'rss_folder'
  ) {
    return [
      {
        key: 'add_all_to_context',
        icon: MessageSquarePlus,
        label: t('actions.add_all_to_context'),
        onClick: actions.handleAddAllToChat,
      },
    ];
  }

  if (node.hasChildren) {
    return [
      {
        key: 'add_all_to_context',
        icon: MessageSquarePlus,
        label: t('actions.add_all_to_context'),
        onClick: actions.handleAddAllToChat,
      },
      {
        key: 'add_it_to_context',
        icon: MessageSquareQuote,
        label: t('actions.add_it_to_context'),
        onClick: actions.handleAddToChat,
      },
    ];
  }

  return [
    {
      key: 'add_it_to_context',
      icon: MessageSquareQuote,
      label: t('actions.add_it_to_context'),
      onClick: actions.handleAddToChat,
    },
  ];
}
