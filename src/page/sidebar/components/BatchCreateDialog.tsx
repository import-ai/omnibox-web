import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';

import { Button } from '@/components/Button';
import { Input } from '@/components/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import { ResourceSelect } from '@/components/resourceSelect';
import { Label } from '@/components/ui/Label';
import { useSidebarStore } from '@/page/sidebar/store';
import {
  getDescendantIds,
  getTopLevelSelectedIds,
} from '@/page/sidebar/store/utils';

interface BatchCreateDialogProps {
  open: boolean;
  namespaceId: string;
  defaultTargetId: string;
  selectedIds: string[];
  onOpenChange: (open: boolean) => void;
  onConfirm: (folderName: string, targetId: string) => Promise<boolean | void>;
}

export function BatchCreateDialog({
  open,
  namespaceId,
  defaultTargetId,
  selectedIds,
  onOpenChange,
  onConfirm,
}: BatchCreateDialogProps) {
  const { t } = useTranslation();
  const [folderName, setFolderName] = useState('');
  const [targetId, setTargetId] = useState(defaultTargetId);
  const [loading, setLoading] = useState(false);
  const nodes = useSidebarStore(state => state.nodes);
  const disabledTargetIds = useMemo(() => {
    const topLevelSelectedIds = getTopLevelSelectedIds(nodes, selectedIds);
    return topLevelSelectedIds.flatMap(id => [
      id,
      ...getDescendantIds(nodes, id),
    ]);
  }, [nodes, selectedIds]);

  useEffect(() => {
    if (open) {
      setTargetId(defaultTargetId);
    }
  }, [defaultTargetId, open]);

  const handleConfirm = async () => {
    const trimmed = folderName.trim();
    if (!trimmed || !targetId) return;
    if (trimmed.length > 128) {
      toast.error(t('batch.name_too_long', { max: 128 }), {
        position: 'bottom-right',
      });
      return;
    }

    setLoading(true);
    try {
      const shouldClose = await onConfirm(trimmed, targetId);
      if (shouldClose === false) return;
      setFolderName('');
      onOpenChange(false);
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setFolderName('');
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-product-dialog="resource_batch_create_dialog"
        outsideCloseTrackName="sidebar_overlay_close"
        outsideCloseTarget="batch"
        className="bg-popover w-[480px] max-w-[90%] sm:max-w-[90%]"
      >
        <DialogHeader>
          <DialogTitle>{t('batch.create_tooltip')}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4 py-4">
          <div className="flex items-center gap-2">
            <Label htmlFor="batch-folder-name" className="min-w-12">
              {t('batch.create_name_label')}
            </Label>
            <Input
              id="batch-folder-name"
              value={folderName}
              onChange={event => setFolderName(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  handleConfirm();
                }
              }}
              placeholder={t('batch.create_placeholder')}
              autoFocus
            />
          </div>
          <div className="flex items-center gap-2">
            <Label className="min-w-12">{t('batch.create_target_label')}</Label>
            <ResourceSelect
              outsideCloseTrackName="sidebar_overlay_close"
              outsideCloseTarget="resource"
              namespaceId={namespaceId}
              resourceId={targetId}
              disabledIds={disabledTargetIds}
              disabledTooltip={t('batch.operating_resource')}
              disableSmartFolders
              smartFolderDisabledTooltip={t(
                'batch.smart_folder_unsupported_action'
              )}
              loading={loading}
              onChange={setTargetId}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            trackName="sidebar_folder_cancel"
            variant="outline"
            className="bg-transparent shadow-none"
            onClick={handleCancel}
            disabled={loading}
          >
            {t('cancel')}
          </Button>
          <Button
            data-dialog-values={JSON.stringify({
              has_value: Boolean(folderName.trim()),
              target_id: targetId,
            })}
            trackName="sidebar_folder_create"
            onClick={handleConfirm}
            className="shadow-none"
            disabled={!folderName.trim() || loading}
          >
            {t('create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
