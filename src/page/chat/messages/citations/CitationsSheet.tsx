import { ChevronRight } from 'lucide-react';
import { VisuallyHidden } from 'radix-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import { Separator } from '@/components/ui/Separator';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/Sheet';
import { onOverlayClose } from '@/lib/trackButtonClick';
import { type Citation } from '@/page/chat/core/types/chatResponse';
import { CitationCard } from '@/page/chat/messages/citations/CitationCard';
import { useShareChatOnly } from '@/page/share/ShareChatOnlyContext';

import {
  DetailLoadState,
  useMessageDetails,
} from '../../conversation/MessageDetailsContext';

interface IProps {
  messageId?: string;
  index: number;
  citations: Citation[];
}

export function CitationsSheet(props: IProps) {
  const { index } = props;
  const [loaded, setLoaded] = useState<Citation[]>([]);
  const citations = props.citations.map(citation => ({
    ...citation,
    ...loaded.find(
      item =>
        item.id === citation.id &&
        item.source_message_id === citation.source_message_id
    ),
  }));
  const details = useMessageDetails();
  const load = async () => {
    const ids = props.citations.flatMap(citation =>
      citation.source_message_id ? [citation.source_message_id] : []
    );
    const result = await details.load(ids);
    if (result)
      setLoaded(
        props.citations.map(citation => ({
          ...citation,
          ...result[citation.source_message_id ?? '']?.attrs?.citations?.find(
            item => item.id === citation.id
          ),
        }))
      );
  };
  const { t, i18n } = useTranslation();
  const chatOnly = useShareChatOnly();
  const [open, setOpen] = useState(false);
  const isEnglish = i18n.language === 'en-US';
  const plural = isEnglish && citations.length > 1 ? 's' : '';

  // The trigger only exists to open the cited resources, which a chat-only
  // share does not surface.
  if (citations.length === 0 || chatOnly) {
    return null;
  }

  return (
    <Sheet
      open={open}
      onOpenChange={value => {
        setOpen(value);
        if (value) void load();
      }}
    >
      <SheetTrigger asChild>
        <Button
          data-product-button="citation_open"
          trackName="chat_citation_open"
          variant="outline"
          size="sm"
        >
          {citations.length} {t('chat.citations')}
          {plural} <ChevronRight />
        </Button>
      </SheetTrigger>
      <SheetContent
        data-product-dialog="chat_citations_dialog"
        data-dialog-params={JSON.stringify({
          message_id: props.messageId,
        })}
        onPointerDownOutside={onOverlayClose('chat_overlay_close', 'citation')}
        className="p-0"
      >
        <SheetHeader className="px-4 py-3">
          <SheetTitle>{t('chat.citations_results')}</SheetTitle>
          <VisuallyHidden.Root>
            <SheetDescription></SheetDescription>
          </VisuallyHidden.Root>
        </SheetHeader>
        <Separator />
        <div className="overflow-y-auto h-[calc(100svh-53px)]">
          <DetailLoadState
            {...details}
            retry={() => {
              void load();
            }}
          />
          {citations.map((citation, i) => (
            <CitationCard
              key={index + i}
              index={citation.index ?? index + i}
              citation={citation}
              onOpenResource={() => setOpen(false)}
            />
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
