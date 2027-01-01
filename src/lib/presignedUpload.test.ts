/** @jest-environment jsdom */

import {
  type UploadFileTransport,
  uploadPresignedFile,
} from './presignedUpload';

jest.mock('i18next', () => ({
  t: (key: string) => key,
}));

const fileInfo = {
  post_url: 'https://storage.example/upload',
  post_fields: [['policy', 'signed']] as [string, string][],
};

describe('uploadPresignedFile', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('uses the host transport for presigned uploads', async () => {
    const upload = jest
      .fn<ReturnType<UploadFileTransport>, Parameters<UploadFileTransport>>()
      .mockResolvedValue(undefined);
    const file = new File(['file body'], 'notes.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    await uploadPresignedFile(fileInfo, file, upload);

    expect(upload).toHaveBeenCalledTimes(1);
    const request = upload.mock.calls[0][0];
    expect(request.url).toBe(fileInfo.post_url);
    expect(request.fields).toEqual(fileInfo.post_fields);
    expect(request.filename).toBe('notes.docx');
    expect(new TextDecoder().decode(request.data)).toBe('file body');
  });

  it('keeps browser uploads on the direct CORS path', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 204 }));
    const file = new File(['file body'], 'notes.docx');

    await uploadPresignedFile(fileInfo, file);

    expect(fetch).toHaveBeenCalledWith(
      fileInfo.post_url,
      expect.objectContaining({
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
      })
    );
  });

  it('localizes host upload failures', async () => {
    const upload = jest
      .fn<ReturnType<UploadFileTransport>, Parameters<UploadFileTransport>>()
      .mockRejectedValue(new Error('Failed to fetch'));
    const file = new File(['file body'], 'notes.docx');

    await expect(
      uploadPresignedFile(fileInfo, file, upload)
    ).rejects.toMatchObject({ message: 'upload.failed' });
  });

  it('localizes browser upload failures', async () => {
    jest
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Failed to fetch'));
    const file = new File(['file body'], 'notes.docx');

    await expect(uploadPresignedFile(fileInfo, file)).rejects.toMatchObject({
      message: 'upload.failed',
    });
  });
});
