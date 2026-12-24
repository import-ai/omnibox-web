import './checkoutQr.css';

import QRCode from 'qrcode';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

function matrix(url: string) {
  try {
    // At 120px, the 73- and 81-module grids distort finder patterns on
    // 1x displays. Use the next grid without changing the payment payload.
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const { modules } =
      qr.version === 14 || qr.version === 16
        ? QRCode.create(url, {
            version: qr.version + 1,
            errorCorrectionLevel: 'M',
          })
        : qr;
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
        width="120"
        height="120"
        viewBox={'0 0 ' + qr.size + ' ' + qr.size}
        shapeRendering="crispEdges"
      >
        <path d={qr.path} fill="#141922" />
      </svg>
      <span aria-hidden="true" className="pricing-qr-sweep" />
    </div>
  );
}
