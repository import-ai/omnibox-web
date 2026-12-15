import { type MouseEvent, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import { Badge } from '@/components/ui/Badge';
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/HoverCard';
import { trackProductAction, trackProductLink } from '@/lib/buttonInteraction';
import { captureHoverCardViewed, messageIdOf } from '@/lib/hoverCardExposure';
import { safeParseURL } from '@/lib/utils';
import { useChatRouteParams } from '@/page/chat/ChatRouteParamsContext';
import type { Citation } from '@/page/chat/core/types/chatResponse';
import {
  appendLineNumber,
  getCitationLineNumber,
} from '@/page/chat/messages/citations/citationUtils';
import { formatCitation } from '@/page/chat/messages/citations/utils';
import { useChatResourceNavigation } from '@/page/chat/useChatResourceNavigation';
import { resolveCitationTarget } from '@/page/copilot/citationTarget';

import {
  DetailLoadState,
  useCitationDetails,
} from '../../conversation/MessageDetailsContext';

export interface CitationIconProps {
  index: number;
  citation: Citation;
}

export function CitationHoverIcon(props: CitationIconProps) {
  const { index } = props;
  const details = useCitationDetails(props.citation);
  const { citation } = details;
  const { name, link } = formatCitation(citation);
  const lineNumber = getCitationLineNumber(citation.id);
  const { namespaceId, conversationId } = useChatRouteParams();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { openResource } = useChatResourceNavigation();
  const [hoverCardOpen, setHoverCardOpen] = useState(false);

  const openCitation = (event: MouseEvent<HTMLElement>) => {
    const target = resolveCitationTarget(citation.link, namespaceId);
    if (
      target.kind === 'resource' ||
      (target.kind === 'external' &&
        (safeParseURL(target.href)?.origin === location.origin ||
          /^\/(?!\/)/.test(target.href)))
    )
      trackProductAction('product:citation_source');
    if (
      target.kind === 'resource' &&
      namespaceId &&
      openResource(event, target.resourceId, lineNumber)
    ) {
      return;
    }
    if (target.kind !== 'unavailable' && link) {
      if (target.kind === 'external') trackProductLink('citation_source', link);
      window.open(
        target.kind === 'resource' ? appendLineNumber(link, lineNumber) : link,
        '_blank',
        'noopener,noreferrer'
      );
    }
  };
  return (
    <HoverCard
      open={hoverCardOpen}
      onOpenChange={open => {
        setHoverCardOpen(open);
        if (!open) return;
        void details.load();
        const target = resolveCitationTarget(citation.link, namespaceId);
        const messageId = messageIdOf(triggerRef.current);
        captureHoverCardViewed(
          'citation_hover_card',
          `${messageId}:${citation.id ?? index}`,
          {
            chat_id: conversationId || undefined,
            message_id: messageId,
            resource_id:
              target.kind === 'resource' ? target.resourceId : undefined,
          }
        );
      }}
    >
      <HoverCardTrigger asChild>
        <Button
          ref={triggerRef}
          trackName="chat_citation_open"
          variant="link"
          className="px-0 py-0 h-auto align-baseline hover:no-underline"
          onClick={e => {
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.blur();
            setHoverCardOpen(false);
            openCitation(e);
          }}
        >
          <Badge
            variant="secondary"
            className="rounded-full px-1 hover:text-primary-foreground hover:bg-primary"
          >
            {index + 1}
          </Badge>
        </Button>
      </HoverCardTrigger>
      <HoverCardContent className="w-80">
        <div>
          <DetailLoadState
            {...details}
            retry={() => {
              void details.load();
            }}
          />
          <p className="font-semibold line-clamp-2">{citation.title}</p>
          <div className="text-sm line-clamp-4">{citation.snippet}</div>
          <div className="text-muted-foreground text-xs mt-1">{name}</div>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}
