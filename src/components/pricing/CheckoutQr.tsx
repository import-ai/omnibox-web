import './checkoutQr.css';

import QRCode from 'qrcode';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

function matrix(url: string) {
  try {
    const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
    let path = '';
    for (let y = 0; y < modules.size; y++) {
      for (let x = 0; x < modules.size; x++) {
        if (modules.get(y, x)) path += 'M' + x + ' ' + y + 'h1v1h-1z';
      }
    }
    return { size: modules.size, path };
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
    <div className="bg-white p-[11px]">
      <svg
        role="img"
        aria-label={t('pricing.payment.qr_label')}
        width={Math.max(120, qr.size * 2)}
        height={Math.max(120, qr.size * 2)}
        className="h-auto max-w-[158px] [@media(min-resolution:2dppx)]:w-[120px]"
        viewBox={'0 0 ' + qr.size + ' ' + qr.size}
        shapeRendering="crispEdges"
      >
        <path d={qr.path} fill="#141922" />
      </svg>
      <span aria-hidden="true" className="pricing-qr-sweep" />
    </div>
  );
}
