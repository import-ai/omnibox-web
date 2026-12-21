import { Copy, Link } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { isMiniProgramResource } from '@/lib/miniProgram';
import { copyExternalLink, externalUrl } from '@/lib/miniProgramLinks';

import { ATTRIBUTE_STYLES } from './constants';

interface UrlAttributeProps {
  url: string;
}

export function UrlAttribute({ url }: UrlAttributeProps) {
  const { t } = useTranslation();

  const external = isMiniProgramResource() && externalUrl(url);

  return (
    <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-4">
      <div className={ATTRIBUTE_STYLES.containerLabel}>
        <Link className={`shrink-0 ${ATTRIBUTE_STYLES.icon}`} />
        <span className={ATTRIBUTE_STYLES.label}>
          {t('resource.attrs.url')}
        </span>
      </div>
      {external ? (
        <button
          type="button"
          data-product-button="source_url"
          className={`flex min-w-0 items-center gap-2 text-left ${ATTRIBUTE_STYLES.value}`}
          onClick={() => copyExternalLink(external, t)}
        >
          <span className="truncate">{url}</span>
          <Copy className="size-4 shrink-0" aria-hidden />
          <span className="sr-only">{t('actions.copy_link')}</span>
        </button>
      ) : (
        <a
          target="_blank"
          data-product-button="source_url"
          href={url}
          className={`block min-w-0 w-full truncate overflow-hidden ${ATTRIBUTE_STYLES.value} hover:underline`}
        >
          {url}
        </a>
      )}
    </div>
  );
}
