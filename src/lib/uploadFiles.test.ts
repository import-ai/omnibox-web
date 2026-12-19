/** @jest-environment jsdom */
import posthog from 'posthog-js';

import { http } from './request';
import { uploadFiles } from './uploadFiles';

jest.mock('./request', () => ({ http: { post: jest.fn() } }));
jest.mock('./pageViews', () => ({ currentProductPage: () => undefined }));
jest.mock('posthog-js', () => ({ __loaded: true, capture: jest.fn() }));

test('correlates each file using its start event only on our own APIs', async () => {
  const storage = jest.fn().mockResolvedValue({ ok: true });
  const prev = globalThis.fetch;
  globalThis.fetch = storage;
  let count = 0;
  (posthog.capture as jest.Mock).mockImplementation((event: string) => ({
    uuid: event === 'resource_add_started' ? 'file-' + ++count : 'other',
  }));
  const post = jest.mocked(http.post);
  post.mockResolvedValue({
    id: 'file',
    post_url: 'https://storage.example/upload',
  });
  try {
    const files = ['a', 'b'].map(
      name => new File(['data'], name)
    ) as unknown as FileList;
    await uploadFiles(files, { namespaceId: 'ns', parentId: 'root' });
    expect(
      post.mock.calls.map(([, , config]) => config?.posthogEventId)
    ).toEqual(['file-1', 'file-1', 'file-2', 'file-2']);
    expect(storage).toHaveBeenCalledTimes(2);
    for (const [, init] of storage.mock.calls) {
      expect(init.headers).toBeUndefined();
    }
    expect(
      jest.mocked(posthog.capture).mock.calls.map(([name]) => name)
    ).toEqual([
      'resource_add_started',
      'resource_add_success',
      'resource_add_started',
      'resource_add_success',
    ]);
  } finally {
    globalThis.fetch = prev;
  }
});
