import QRCode from 'qrcode';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

function matrix(url: string) {
  try {
    const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
    // Draw whole modules, with a four-module quiet zone on every edge.
    let path = '';
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        if (modules.get(y, x))
          path += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z';
      }
    }
    return { size: modules.size + 8, path };
  } catch {
    return null;
  }
}

export function CheckoutQr({ url }: { url: string }) {
  const { t } = useTranslation();
  const qr = useMemo(() => matrix(url), [url]);
  if (!qr)
    return (
      <span role="alert" className="text-xs">
        {t('pricing.payment.qr_invalid')}
      </span>
    );
  return (
    <svg
      role="img"
      aria-label={t('pricing.payment.qr_label')}
      width={Math.max(140, qr.size * 2)}
      height={Math.max(140, qr.size * 2)}
      className="[@media(min-resolution:2dppx)]:size-[140px]"
      viewBox={'0 0 ' + qr.size + ' ' + qr.size}
      shapeRendering="crispEdges"
    >
      <rect width="100%" height="100%" fill="white" />
      <path d={qr.path} fill="#141922" />
    </svg>
  );
}
