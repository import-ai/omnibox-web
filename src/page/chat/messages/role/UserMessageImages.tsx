import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ImagePreviewDialog } from '@/components/ImagePreviewDialog';
import { trackButtonClick } from '@/lib/trackButtonClick';

import type { UserMessageImagePart } from './userMessageTokens';

export function UserMessageImages({
  images,
}: {
  images: UserMessageImagePart[];
}) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<UserMessageImagePart | null>(null);
  const invokerRef = useRef<HTMLButtonElement | null>(null);

  if (images.length === 0) return null;

  return (
    <>
      <div className="mb-2 flex flex-wrap justify-end gap-2">
        {images.map(image => (
          <button
            key={image.attachment_id}
            type="button"
            aria-label={t('chat.image.preview')}
            className="relative"
            onClick={event => {
              trackButtonClick('chat_image_open');
              const handleClick = (
                event: React.MouseEvent<HTMLButtonElement>
              ) => {
                invokerRef.current = event.currentTarget;
                setPreview(image);
              };
              if (typeof handleClick === 'function') {
                (handleClick as (value?: typeof event) => void)(event);
              }
            }}
          >
            <img
              src={image.preview_url}
              alt={image.name}
              className="size-16 rounded-md object-cover"
            />
          </button>
        ))}
      </div>
      <ImagePreviewDialog
        entry="chat"
        items={images.map(image => ({
          id: image.attachment_id,
          src: image.preview_url,
          alt: image.name,
        }))}
        initialItemId={preview?.attachment_id}
        open={preview !== null}
        src={preview?.preview_url}
        invokerRef={invokerRef}
        onOpenChange={open => {
          if (!open) setPreview(null);
        }}
      />
    </>
  );
}
