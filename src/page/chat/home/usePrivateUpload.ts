import { useContext, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';

import { usePaywall } from '@/components/paywall/paywallContext';
import { HostContentContext } from '@/hooks/hostContentContext';
import { useNamespaceInfo } from '@/hooks/useNamespaceInfo';
import type { IResourceData } from '@/interface';
import { isStorageQuotaError } from '@/lib/paywallErrors';
import { http } from '@/lib/request';
import { requestErrorEventId } from '@/lib/requestErrorEvent';
import { uploadFiles } from '@/lib/uploadFiles';
import { navigateToResource } from '@/page/resource/resourceNavigation';

export function usePrivateUpload(navigateAfterUpload: boolean) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { namespace_id: namespaceId } = useParams();
  const hostContent = useContext(HostContentContext);
  const [progress, setProgress] = useState('');
  const { showPaywall } = usePaywall();
  const { namespace } = useNamespaceInfo(namespaceId);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const handleFileUpload = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = event.target.files;
    const uid = localStorage.getItem('uid');
    if (!files || files.length === 0) return;

    if (uploading) return;

    if (!namespaceId) {
      toast.error('Namespace not found');
      return;
    }

    if (namespace?.expired) {
      showPaywall('namespace_expired', {
        namespaceId,
        tier: namespace.tier,
        isOwner: namespace.is_owner,
        trigger: 'home_upload',
      });
      return;
    }

    setUploading(true);
    setProgress(`${0}/${files.length}`);

    try {
      // Fetch the root resources for the namespace
      const rootData: { [key: string]: IResourceData } = await http.get(
        `/namespaces/${namespaceId}/root?namespace_id=${namespaceId}`
      );

      // Get the private space root resource
      if (uid !== localStorage.getItem('uid')) return;
      const privateRoot = rootData['private'];
      if (!privateRoot) {
        toast.error('Private root resource not found');
        return;
      }

      // Upload files to the private root
      const results = await uploadFiles(files, {
        namespaceId,
        parentId: privateRoot.id,
        uploadFile: hostContent?.uploadFile,
        onProgress: ({ done, total }) => {
          setProgress(`${done}/${total}`);
        },
      });

      setProgress('');

      const fileCount = results.length;
      toast.success(t('upload.success', { count: fileCount }));

      if (navigateAfterUpload && results.length > 0) {
        const lastUploadedFile = results[results.length - 1];
        navigateToResource(navigate, `/${namespaceId}/${lastUploadedFile.id}`);
      }
    } catch (error: any) {
      if (isStorageQuotaError(error)) {
        showPaywall(
          namespace?.expired ? 'namespace_expired' : 'storage_limit',
          {
            namespaceId,
            tier: namespace?.tier,
            isOwner: namespace?.is_owner,
            trigger: 'home_upload',
            parentEventId: requestErrorEventId(error),
          }
        );
        return;
      }
      const errorMessage = error?.message || 'Upload failed';
      toast.error(errorMessage);
      console.error('Upload error:', error);
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  return { handleFileUpload, fileInputRef, uploading, progress };
}
