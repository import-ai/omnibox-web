import { t } from 'i18next';

import type { UploadFileInfo } from '@/interface';

export interface UploadFileTransport {
  (request: {
    url: string;
    fields: [string, string][];
    filename: string;
    mimetype: string;
    data: ArrayBuffer;
  }): Promise<void>;
}

function uploadFailure(error: unknown): Error {
  return new Error(t('upload.failed'), { cause: error });
}

export async function uploadPresignedFile(
  fileInfo: Pick<UploadFileInfo, 'post_url' | 'post_fields'>,
  file: File,
  transport?: UploadFileTransport
): Promise<void> {
  const fields = fileInfo.post_fields || [];

  try {
    if (transport) {
      await transport({
        url: fileInfo.post_url,
        fields,
        filename: file.name,
        mimetype: file.type,
        data: await file.arrayBuffer(),
      });
      return;
    }

    const formData = new FormData();
    for (const [key, value] of fields) formData.append(key, value);
    formData.append('file', file);
    const response = await fetch(fileInfo.post_url, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      body: formData,
    });
    if (!response.ok) {
      throw new Error(`File upload failed (${response.status})`);
    }
  } catch (error) {
    throw uploadFailure(error);
  }
}
