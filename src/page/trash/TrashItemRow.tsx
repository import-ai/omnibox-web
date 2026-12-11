import { Delete, Undo2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { IconButton } from '@/components/omnibox/IconButton';
import ResourceTypeIcon from '@/components/ResourceTypeIcon';

import { TrashItem as TrashItemType } from './types';

interface TrashItemProps {
  item: TrashItemType;
  onRestore: (id: string) => void;
  onDelete: (id: string) => void;
}

export function TrashItemRow({ item, onRestore, onDelete }: TrashItemProps) {
  const { t } = useTranslation();

  return (
    <div className="group/trash-item relative flex items-center gap-1.5 rounded-md px-3 py-1.5 hover:bg-sidebar-accent">
      <div className="size-4 shrink-0 [&>svg]:size-4">
        <ResourceTypeIcon expand={false} resource={item} />
      </div>
      <span className="flex-1 truncate text-sm group-hover/trash-item:pr-[50px]">
        {item.name || t('untitled')}
      </span>
      <div className="pointer-events-none absolute right-2 flex items-center gap-0.5 opacity-0 group-hover/trash-item:pointer-events-auto group-hover/trash-item:opacity-100">
        <IconButton
          data-product-value={item.id}
          trackName="trash_restore_confirm"
          size="xs"
          tone="sidebar"
          label={t('trash.restore')}
          className="hover:bg-transparent"
          onClick={() => onRestore(item.id)}
        >
          <Undo2 className="size-4" />
        </IconButton>
        <IconButton
          data-product-value={item.id}
          trackName="trash_item_delete"
          size="xs"
          tone="sidebar"
          destructive
          label={t('trash.delete_permanently')}
          className="hover:bg-transparent"
          onClick={() => onDelete(item.id)}
        >
          <Delete className="size-4" />
        </IconButton>
      </div>
    </div>
  );
}
