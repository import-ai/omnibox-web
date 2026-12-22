import type { OmniboxEditorProps } from '@import-ai/omnibox-editor';
import type { TFunction } from 'i18next';
import { Copy } from 'lucide-react';

import type { Resource } from '@/interface';
import { isMiniProgramResource } from '@/lib/miniProgram';
import {
  copyExternalLink,
  embedLink,
  externalUrl,
} from '@/lib/miniProgramLinks';

export function miniProgramEditorProps(
  resource: Pick<Resource, 'attrs' | 'name'>,
  t: TFunction
): Pick<OmniboxEditorProps, 'renderIframe' | 'onOpenLink'> {
  if (!isMiniProgramResource()) return {};

  const original = resource.attrs?.article_url || resource.attrs?.url;
  return {
    onOpenLink(href) {
      const url = externalUrl(href);
      if (!url) return false;
      copyExternalLink(url, t);
      return true;
    },
    renderIframe({ src, title }) {
      const link = embedLink(src, original);
      if (!link) return <span>{t('actions.embed_unavailable')}</span>;
      const { href: url, video } = link;
      const cover = url === original && resource.attrs?.cover;
      return (
        <button
          type="button"
          className="my-3 flex w-full items-center gap-3 rounded-lg border border-border bg-muted/50 p-3 text-left text-sm"
          onClick={() => copyExternalLink(url, t)}
        >
          {typeof cover === 'string' && /^https:\/\//.test(cover) && (
            <img
              src={cover}
              alt=""
              className="h-14 w-20 rounded object-cover"
            />
          )}
          <span className="min-w-0">
            <span className="line-clamp-2 break-words">
              {title || resource.name || new URL(url).hostname}
            </span>
            <span className="mt-1 flex items-center gap-1 text-muted-foreground">
              <Copy className="size-4" />
              {t(video ? 'actions.copy_video_link' : 'actions.copy_link')}
            </span>
          </span>
        </button>
      );
    },
  };
}
