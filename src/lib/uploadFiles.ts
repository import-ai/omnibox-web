import { t } from 'i18next';

import { IResourceData, UploadFileInfo } from '@/interface';
import { http } from '@/lib/request';
import { checkInviteTasks } from '@/page/inviteReferral/settlement';

import { trackFileAddition } from './resourceBusinessEvents';

export interface UploadProgress {
  done: number;
  total: number;
}

export type UploadProgressCallback = (progress: UploadProgress) => void;

function throwUploadRequestError(error: any): never {
  if (error.response?.data?.message) {
    // Preserve the backend code so callers can route quota failures to the
    // paywall instead of a generic toast.
    const wrapped: Error & { code?: string; cause?: unknown } = Object.assign(
      new Error(error.response.data.message),
      { cause: error }
    );
    if (typeof error.response.data.code === 'string') {
      wrapped.code = error.response.data.code;
    }
    throw wrapped;
  }
  throw error;
}

async function uploadFile(
  namespaceId: string,
  parentId: string,
  file: File
): Promise<IResourceData> {
  let fileInfo: UploadFileInfo;
  try {
    fileInfo = await http.post(
      `/namespaces/${namespaceId}/resources/files`,
      {
        name: file.name,
        mimetype: file.type,
        size: file.size,
      },
      { mute: true }
    );
  } catch (error: any) {
    throwUploadRequestError(error);
  }
  const formData = new FormData();
  for (const [key, value] of fileInfo.post_fields || []) {
    formData.append(key, value);
  }
  formData.append('file', file);
  const resp = await fetch(fileInfo.post_url, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    body: formData,
  });
  if (!resp.ok) {
    throw new Error(t('upload.failed'));
  }
  try {
    return await http.post(
      `/namespaces/${namespaceId}/resources`,
      {
        parentId,
        resourceType: 'file',
        name: file.name,
        file_id: fileInfo.id,
      },
      { mute: true }
    );
  } catch (error: any) {
    throwUploadRequestError(error);
  }
}

export async function uploadFiles(
  files: FileList,
  args: {
    namespaceId: string;
    parentId: string;
    onProgress?: UploadProgressCallback;
    guideId?: string;
    onUploaded?: (resource: IResourceData) => void;
  }
): Promise<Array<IResourceData>> {
  const results: IResourceData[] = [];
  const fileArray = Array.from(files);
  const total = fileArray.length;

  args.onProgress?.({
    done: 0,
    total,
  });

  const uid =
    typeof window === 'undefined' ? null : window.localStorage.getItem('uid');
  try {
    for (let i = 0; i < total; i++) {
      const file = fileArray[i];
      const res = await trackFileAddition(
        () => uploadFile(args.namespaceId, args.parentId, file),
        args.guideId
      );
      results.push(res);
      args.onUploaded?.(res);
      args.onProgress?.({
        done: i + 1,
        total,
      });
    }

    return results;
  } finally {
    if (results.length) checkInviteTasks(uid);
  }
}
