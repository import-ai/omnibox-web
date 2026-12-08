import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  ImagePreviewDialog,
  type ImageViewerItem,
} from '@/components/ImagePreviewDialog';
import { trackProductAction } from '@/lib/buttonInteraction';
import { trackButtonClick } from '@/lib/trackButtonClick';

export function ResourceCommentDraftImage({
  src,
  items,
  itemId,
}: {
  src: string;
  items?: ImageViewerItem[];
  itemId?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const invokerRef = useRef<HTMLButtonElement>(null);

  return (
    <>
      <button
        ref={invokerRef}
        type="button"
        className="omnibox-comment-draft-image"
        aria-label={t('chat.image.preview')}
        onClick={event => {
          trackProductAction('product:comment_image');
          trackButtonClick('resource_comment_open');
          const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
            event.stopPropagation();
            setOpen(true);
          };
          if (typeof handleClick === 'function') {
            (handleClick as (value?: typeof event) => void)(event);
          }
        }}
      >
        <img src={src} alt="" />
      </button>
      <ImagePreviewDialog
        entry="comment"
        src={src}
        items={items}
        initialItemId={itemId}
        open={open}
        invokerRef={invokerRef}
        onOpenChange={setOpen}
      />
    </>
  );
}
