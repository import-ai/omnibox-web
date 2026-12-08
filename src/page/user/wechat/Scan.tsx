import { MoveLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/Button';
import type { AuthTraceHeaders } from '@/lib/productAnalytics';

import { ScanForm } from './ScanForm';

interface IProps {
  headers?: AuthTraceHeaders;
  onScan: (value: boolean) => void;
}

export default function Scan(props: IProps) {
  const { onScan } = props;
  const { t } = useTranslation();
  const handleBack = () => {
    onScan(false);
  };

  return (
    <>
      <ScanForm headers={props.headers} />
      <Button
        data-product-button="scan_back"
        trackName="user_login_navigate"
        variant="outline"
        onClick={handleBack}
        className="w-full [&_svg]:size-5 [&_svg]:relative [&_svg]:top-[2px] dark:[&_svg]:fill-white"
      >
        <MoveLeft />
        {t('login.back')}
      </Button>
    </>
  );
}
