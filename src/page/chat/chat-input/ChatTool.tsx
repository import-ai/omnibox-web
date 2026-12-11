import {
  Check,
  FileSearch,
  Globe,
  ImagePlus,
  Lightbulb,
  Plus,
} from 'lucide-react';
import { VisuallyHidden } from 'radix-ui';
import type { ReactNode } from 'react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/omnibox/Dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import type { ResourceMeta } from '@/interface';
import { onOverlayClose, trackButtonClick } from '@/lib/trackButtonClick';
import { cn } from '@/lib/utils';
import { ToolType } from '@/page/chat/chat-input/types';

import { CHAT_IMAGE_TYPES } from './chatImages';
import { focusResourceDialogOnOpen } from './chatToolFocus';
import { composerControlHoverClass } from './composerControlClass';

const datasource = [
  {
    label: 'web_search',
    value: ToolType.WEB_SEARCH,
    Icon: Globe,
  },
  {
    label: 'reasoning',
    value: ToolType.REASONING,
    Icon: Lightbulb,
  },
];

interface IProps {
  surface?: 'home' | 'conversation';
  tools: Array<ToolType>;
  thinkingSelectorEnabled?: boolean;
  renderResourcePicker?: (
    onSelect: (resource: ResourceMeta) => void
  ) => ReactNode;
  onBeforeOpen: () => void;
  onToolToggle: (tool: ToolType) => void;
  onResourceSelect: (resource: ResourceMeta) => void;
  onImageSelect: (files: File[]) => void;
  imageUploadDisabled?: boolean;
  imageUploadDisabledReason?: string;
}

export default function ChatTool(props: IProps) {
  const {
    tools,
    surface,
    renderResourcePicker,
    onBeforeOpen,
    onToolToggle,
    onResourceSelect,
    onImageSelect,
    imageUploadDisabled = false,
    imageUploadDisabledReason,
  } = props;
  const { t } = useTranslation();
  const [resourceDialogOpen, setResourceDialogOpen] = useState(false);
  const resourceDialogRef = useRef<HTMLDivElement>(null);
  const resourceDialogOpenedByPointerRef = useRef(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const imageMenuItem = (
    <DropdownMenuItem
      className={cn(
        'cursor-pointer gap-2 rounded-lg px-2 py-2',
        imageUploadDisabled && 'cursor-not-allowed opacity-50'
      )}
      aria-disabled={imageUploadDisabled}
      onClick={
        imageUploadDisabled
          ? undefined
          : () => {
              trackButtonClick('chat_image_upload', { surface });
              imageInputRef.current?.click();
            }
      }
      onSelect={event => {
        if (imageUploadDisabled) event.preventDefault();
      }}
    >
      <ImagePlus className="size-4 text-muted-foreground" />
      <span className="flex-1">{t('chat.image.add')}</span>
    </DropdownMenuItem>
  );

  return (
    <>
      <DropdownMenu
        onOpenChange={open => {
          if (open) trackButtonClick('chat_tool_open', { surface });
        }}
      >
        <Tooltip delayDuration={0}>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className={cn('size-8 rounded-full', composerControlHoverClass)}
                aria-label={t('chat.tools.more')}
                onPointerDown={onBeforeOpen}
              >
                <Plus />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{t('chat.tools.more')}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          onPointerDownOutside={onOverlayClose('chat_overlay_close', 'tool')}
          side="top"
          align="start"
          className="w-52 p-1"
        >
          <div className="px-2 py-1 text-xs text-muted-foreground">
            {t('chat.tools.add')}
          </div>
          {renderResourcePicker && (
            <DropdownMenuItem
              className="cursor-pointer gap-2 rounded-lg px-2 py-2"
              onPointerDown={() => {
                resourceDialogOpenedByPointerRef.current = true;
              }}
              onKeyDown={() => {
                resourceDialogOpenedByPointerRef.current = false;
              }}
              onClick={() => {
                trackButtonClick('chat_resource_open', { surface });
                setResourceDialogOpen(true);
              }}
            >
              <FileSearch className="size-4 text-muted-foreground" />
              <span className="flex-1">{t('chat.tools.select_resource')}</span>
            </DropdownMenuItem>
          )}
          {imageUploadDisabled ? (
            <Tooltip delayDuration={0}>
              <TooltipTrigger asChild>{imageMenuItem}</TooltipTrigger>
              <TooltipContent side="right">
                {imageUploadDisabledReason ??
                  t('chat.image.agent_1_1_unsupported')}
              </TooltipContent>
            </Tooltip>
          ) : (
            imageMenuItem
          )}
          {datasource
            .filter(
              item =>
                !props.thinkingSelectorEnabled ||
                item.value !== ToolType.REASONING
            )
            .map(({ label, value, Icon }) => (
              <DropdownMenuItem
                key={value}
                className="cursor-pointer gap-2 rounded-lg px-2 py-2"
                onClick={() => {
                  trackButtonClick('chat_tool_toggle', {
                    surface,
                    tool: value,
                  });
                  onToolToggle(value);
                }}
              >
                <Icon className="size-4 text-muted-foreground" />
                <span className="flex-1">{t('chat.tools.' + label)}</span>
                {tools.includes(value) && (
                  <Check className="size-4 text-blue-500! [&_path]:text-blue-500!" />
                )}
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={imageInputRef}
        type="file"
        disabled={imageUploadDisabled}
        accept={CHAT_IMAGE_TYPES.join(',')}
        multiple
        className="hidden"
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          if (!imageUploadDisabled) onImageSelect(files);
          event.target.value = '';
        }}
      />
      {renderResourcePicker && (
        <Dialog
          open={resourceDialogOpen}
          onOpenChange={open => {
            setResourceDialogOpen(open);
            if (!open) resourceDialogOpenedByPointerRef.current = false;
          }}
        >
          <DialogContent
            data-product-dialog="chat_resource_picker_dialog"
            outsideCloseTrackName="chat_overlay_close"
            outsideCloseTarget="resource"
            ref={resourceDialogRef}
            tabIndex={-1}
            onOpenAutoFocus={event => {
              focusResourceDialogOnOpen(
                event,
                resourceDialogRef.current,
                resourceDialogOpenedByPointerRef.current
              );
              resourceDialogOpenedByPointerRef.current = false;
            }}
            className="w-[480px] max-w-[90%] gap-2 overflow-hidden bg-popover px-4 pb-5 pt-8 outline-hidden"
          >
            <DialogHeader>
              <VisuallyHidden.Root>
                <DialogTitle>{t('chat.tools.select_resource')}</DialogTitle>
                <DialogDescription>
                  {t('chat.tools.select_resource')}
                </DialogDescription>
              </VisuallyHidden.Root>
            </DialogHeader>
            {renderResourcePicker(resource => {
              onResourceSelect(resource);
              setResourceDialogOpen(false);
            })}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
