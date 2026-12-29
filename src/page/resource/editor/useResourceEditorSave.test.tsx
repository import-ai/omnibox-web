/** @jest-environment jsdom */

import type {
  OmniboxEditorCommentSelection,
  TiptapJsonContent,
} from '@import-ai/omnibox-editor';
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type App from '@/hooks/app.class';
import type { Resource } from '@/interface';
import { http } from '@/lib/request';

import { toComparableDocument } from './contentComparison';
import type { EditBaseline } from './editBaseline';
import { useResourceEditorSave } from './useResourceEditorSave';

jest.mock('@import-ai/omnibox-editor', () => ({
  tiptapJsonToMarkdown: jest.fn(() => 'serialized body'),
}));

jest.mock('uuid', () => ({ v4: () => 'ad2ea58f-4676-4ff8-9049-56352482da8a' }));

jest.mock('@/lib/request', () => ({
  http: { post: jest.fn(), patch: jest.fn(), get: jest.fn() },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

class FakeApp {
  private handlers = new Map<string, ((...args: unknown[]) => void)[]>();

  on(event: string, callback: (...args: unknown[]) => void) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), callback]);
    return () => undefined;
  }

  fire(event: string, ...args: unknown[]) {
    this.handlers.get(event)?.forEach(callback => callback(...args));
  }
}

const baselineDocument: TiptapJsonContent = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Original' }] },
  ],
};
const changedDocument: TiptapJsonContent = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Changed' }] },
  ],
};

function makeBaseline(): EditBaseline {
  return {
    resourceId: 'resource',
    originalName: 'Document',
    originalContent: 'Original',
    originalContentHash: 'hash',
    comparableDocument: toComparableDocument(baselineDocument),
  };
}

function Harness({
  app,
  baseline,
  currentDocument = baselineDocument,
  title = 'Document',
  onContentDirtyChange,
  onResource,
  navigate,
  onSuccess,
  onImageConflict,
  onImageError,
  importsEnabled = true,
}: {
  app: FakeApp;
  baseline: EditBaseline | null;
  currentDocument?: TiptapJsonContent;
  title?: string;
  onContentDirtyChange: jest.Mock;
  onResource: jest.Mock;
  navigate: jest.Mock;
  onSuccess: jest.Mock;
  onImageConflict?: jest.Mock;
  onImageError?: jest.Mock;
  importsEnabled?: boolean;
}) {
  const baselineRef = useRef(baseline);
  const editor = useRef({
    isDestroyed: false,
    state: { doc: currentDocument },
    getJSON: () => currentDocument,
  });
  editor.current.state.doc = currentDocument;
  editor.current.getJSON = () => currentDocument;
  const bodyEditorRef = editor as unknown as {
    current: OmniboxEditorCommentSelection['editor'];
  };

  useResourceEditorSave({
    app: app as unknown as App,
    baselineRef,
    onImageConflict,
    onImageError,
    importsEnabled,
    bodyEditorRef,
    contentHash: 'hash',
    getAnchorSync: () => ({
      comment_anchors: [
        { thread_id: 'thread', from: 1, to: 5, quoted_text: 'text' },
      ],
      orphaned_comment_thread_ids: ['orphan'],
    }),
    locationState: null,
    namespaceId: 'namespace',
    navigate,
    onContentDirtyChange,
    onResource,
    resourceId: 'resource',
    title,
  });

  return (
    <button type="button" onClick={() => app.fire('save', onSuccess)}>
      Save
    </button>
  );
}

describe('useResourceEditorSave', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    localStorage.clear();
    jest.mocked(http.post).mockReset();
    jest.mocked(http.patch).mockReset();
    jest.mocked(http.get).mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  async function renderSave(
    props: Partial<React.ComponentProps<typeof Harness>> = {}
  ) {
    const onContentDirtyChange = jest.fn();
    const onResource = jest.fn();
    const navigate = jest.fn();
    const onSuccess = jest.fn();
    const app = new FakeApp();
    await act(async () => {
      root.render(
        <Harness
          app={app}
          baseline={makeBaseline()}
          navigate={navigate}
          onContentDirtyChange={onContentDirtyChange}
          onResource={onResource}
          onSuccess={onSuccess}
          {...props}
        />
      );
    });
    return { app, navigate, onContentDirtyChange, onResource, onSuccess };
  }

  it('finishes without PATCH when neither the title nor body changed', async () => {
    const { app, navigate, onSuccess } = await renderSave();

    act(() => app.fire('save', onSuccess));

    expect(http.patch).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/namespace/resource', {
      state: null,
    });
    expect(onSuccess).toHaveBeenCalled();
  });

  it('submits only the title when the body is unchanged', async () => {
    jest.mocked(http.patch).mockResolvedValue({ id: 'resource' });
    const { app } = await renderSave({ title: 'Renamed' });

    await act(async () => app.fire('save'));
    await Promise.resolve();

    expect(http.patch).toHaveBeenCalledWith(
      '/namespaces/namespace/resources/resource',
      { name: 'Renamed' }
    );
  });

  it('submits body, hash and anchors together for a body change', async () => {
    jest.mocked(http.patch).mockResolvedValue({ id: 'resource' });
    const { app } = await renderSave({ currentDocument: changedDocument });

    await act(async () => app.fire('save'));
    await Promise.resolve();

    expect(http.patch).toHaveBeenCalledWith(
      '/namespaces/namespace/resources/resource',
      {
        content: 'serialized body',
        expected_content_hash: 'hash',
        comment_anchors: [
          { thread_id: 'thread', from: 1, to: 5, quoted_text: 'text' },
        ],
        orphaned_comment_thread_ids: ['orphan'],
      }
    );
  });

  const pasted = {
    type: 'doc',
    content: [
      {
        type: 'image',
        attrs: {
          src: 'http://localhost/personal/source/attachments/cat.png#ob-draft-image',
        },
      },
      {
        type: 'image',
        attrs: {
          src: 'http://localhost/personal/source/attachments/cat.png#ob-draft-image',
        },
      },
    ],
  };
  const item = {
    source_index: 0,
    target_attachment_id: 'saved.png',
    import_id: '003c9471-674d-42b2-bfc6-db8e2737b712',
  };

  it('performs a single prepare and PATCH on the first Save, without on-screen confirmation', async () => {
    jest.mocked(http.post).mockResolvedValue({ items: [item] });
    jest.mocked(http.patch).mockResolvedValue({ id: 'resource' });
    const { app, onSuccess } = await renderSave({ currentDocument: pasted });
    await act(async () => {
      app.fire('save', onSuccess);
      app.fire('save', onSuccess);
    });
    expect(http.post).toHaveBeenCalledTimes(1);
    expect(http.post).toHaveBeenCalledWith(
      '/namespaces/namespace/resources/resource/attachment-imports/prepare',
      expect.objectContaining({
        sources: [
          {
            source_namespace_id: 'personal',
            source_resource_id: 'source',
            attachment_id: 'cat.png',
          },
        ],
      }),
      expect.objectContaining({ mute: true })
    );
    expect(http.patch).toHaveBeenCalledTimes(1);
    expect(http.patch).toHaveBeenCalledWith(
      '/namespaces/namespace/resources/resource',
      expect.objectContaining({
        content: 'serialized body',
        attachment_import_ids: [item.import_id],
        expected_content_hash: 'hash',
      }),
      expect.anything()
    );
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('keeps the draft and retries through the normal Save button after a failed transfer', async () => {
    jest
      .mocked(http.post)
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce({ items: [] })
      .mockResolvedValueOnce({ items: [item] });
    jest.mocked(http.patch).mockResolvedValue({ id: 'resource' });
    const onImageError = jest.fn();
    const { app, onSuccess, navigate } = await renderSave({
      currentDocument: pasted,
      onImageError,
    });
    for (let i = 0; i < 2; i++) {
      await act(async () => app.fire('save', onSuccess));
      expect(http.patch).not.toHaveBeenCalled();
      expect(onSuccess).not.toHaveBeenCalled();
      expect(navigate).not.toHaveBeenCalled();
      expect(onImageError).toHaveBeenLastCalledWith('failed');
    }
    await act(async () => app.fire('save', onSuccess));
    expect(http.patch).toHaveBeenCalledTimes(1);
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('does not persist preview URLs when the server does not support imports', async () => {
    const onImageError = jest.fn();
    const { app, navigate } = await renderSave({
      currentDocument: pasted,
      importsEnabled: false,
      onImageError,
    });
    await act(async () => app.fire('save'));
    expect(http.post).not.toHaveBeenCalled();
    expect(http.patch).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(onImageError).toHaveBeenCalledWith('unsupported');
  });

  it.each([{ title: 'Changed' }, { currentDocument: changedDocument }])(
    'does not overwrite edits made while preparing images: %p',
    async change => {
      let finish!: (value: unknown) => void;
      jest.mocked(http.post).mockImplementation(
        () =>
          new Promise(resolve => {
            finish = resolve;
          })
      );
      const onImageConflict = jest.fn();
      const props = { currentDocument: pasted, onImageConflict };
      const { app, navigate } = await renderSave(props);
      act(() => app.fire('save'));
      await renderSave({ ...props, ...change });
      await act(async () => finish({ items: [item] }));
      expect(http.patch).not.toHaveBeenCalled();
      expect(onImageConflict).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
    }
  );

  it('keeps the edit open if the initial version cannot be fetched', async () => {
    jest.mocked(http.get).mockRejectedValue(new Error('offline'));
    const onImageError = jest.fn();
    const { app, navigate } = await renderSave({
      baseline: { ...makeBaseline(), originalContentHash: undefined },
      currentDocument: pasted,
      onImageError,
    });
    await act(async () => app.fire('save'));
    expect(http.post).not.toHaveBeenCalled();
    expect(http.patch).not.toHaveBeenCalled();
    expect(onImageError).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not apply a late prepare response to a different or closed document', async () => {
    let finish!: (value: unknown) => void;
    jest.mocked(http.post).mockImplementation(
      () =>
        new Promise(resolve => {
          finish = resolve;
        })
    );
    const { app, navigate } = await renderSave({ currentDocument: pasted });
    act(() => app.fire('save'));
    const signal = jest.mocked(http.post).mock.calls[0][2]?.signal;
    await act(async () => root.render(null));
    expect(signal?.aborted).toBe(true);
    await act(async () => finish({ items: [item] }));
    expect(http.patch).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('writes only live image imports alongside the content hash and anchors', async () => {
    jest.mocked(http.patch).mockResolvedValue({ id: 'resource' });
    const id = '003c9471-674d-42b2-bfc6-db8e2737b712';
    const { app } = await renderSave({
      currentDocument: {
        type: 'doc',
        content: [
          {
            type: 'image',
            attrs: {
              src:
                'http://localhost/a/source/attachments/source.png#ob-image-import=' +
                id +
                '/target.png',
            },
          },
        ],
      },
    });
    await act(async () => app.fire('save'));
    expect(http.patch).toHaveBeenCalledWith(
      '/namespaces/namespace/resources/resource',
      expect.objectContaining({
        attachment_import_ids: [id],
        expected_content_hash: 'hash',
        comment_anchors: [
          { thread_id: 'thread', from: 1, to: 5, quoted_text: 'text' },
        ],
      }),
      { timeout: 60000 }
    );
  });

  it.each([
    ['Original', 'fresh', true],
    ['another edit', 'fresh', false],
    ['Original', undefined, false],
  ] as const)(
    'verifies an unversioned image draft against %s, hash %s',
    async (content, content_hash, canSave) => {
      jest.mocked(http.get).mockResolvedValue({ content, content_hash });
      jest.mocked(http.patch).mockResolvedValue({ id: 'resource' });
      const onImageConflict = jest.fn();
      const id = '003c9471-674d-42b2-bfc6-db8e2737b712';
      const { app, navigate } = await renderSave({
        onImageConflict,
        baseline: { ...makeBaseline(), originalContentHash: undefined },
        currentDocument: {
          type: 'doc',
          content: [
            {
              type: 'image',
              attrs: {
                src:
                  'http://localhost/a/source/attachments/source.png#ob-image-import=' +
                  id +
                  '/target.png',
              },
            },
          ],
        },
      });
      await act(async () => app.fire('save'));
      expect(http.get).toHaveBeenCalledTimes(1);
      if (canSave) {
        expect(http.patch).toHaveBeenCalledWith(
          '/namespaces/namespace/resources/resource',
          expect.objectContaining({
            attachment_import_ids: [id],
            expected_content_hash: 'fresh',
            comment_anchors: [
              { thread_id: 'thread', from: 1, to: 5, quoted_text: 'text' },
            ],
          }),
          { timeout: 60000 }
        );
        expect(onImageConflict).not.toHaveBeenCalled();
      } else {
        expect(http.patch).not.toHaveBeenCalled();
        expect(onImageConflict).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      }
    }
  );

  it('submits a body change when a trailing blank paragraph is added', async () => {
    jest.mocked(http.patch).mockResolvedValue({ id: 'resource' });
    const { app } = await renderSave({
      currentDocument: {
        type: 'doc',
        content: [...baselineDocument.content!, { type: 'paragraph' }],
      },
    });

    await act(async () => app.fire('save'));
    await Promise.resolve();

    expect(http.patch).toHaveBeenCalledWith(
      '/namespaces/namespace/resources/resource',
      {
        content: 'serialized body',
        expected_content_hash: 'hash',
        comment_anchors: [
          { thread_id: 'thread', from: 1, to: 5, quoted_text: 'text' },
        ],
        orphaned_comment_thread_ids: ['orphan'],
      }
    );
  });

  it('keeps one in-flight save when save is triggered repeatedly', async () => {
    let resolveRequest: ((resource: Partial<Resource>) => void) | undefined;
    jest.mocked(http.patch).mockImplementation(
      () =>
        new Promise(resolve => {
          resolveRequest = resolve;
        })
    );
    const { app } = await renderSave({ title: 'Renamed' });

    act(() => app.fire('save'));
    act(() => app.fire('save'));
    expect(http.patch).toHaveBeenCalledTimes(1);

    await act(async () => resolveRequest?.({ id: 'resource' }));
  });

  it('blocks save until the baseline is ready', async () => {
    const { app, navigate, onSuccess } = await renderSave({ baseline: null });

    act(() => app.fire('save', onSuccess));

    expect(http.patch).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('keeps the editor state when the request fails', async () => {
    jest.mocked(http.patch).mockRejectedValue(new Error('conflict'));
    const { app, navigate, onContentDirtyChange, onSuccess } = await renderSave(
      {
        currentDocument: changedDocument,
      }
    );

    await act(async () => app.fire('save', onSuccess));
    await Promise.resolve();

    expect(http.patch).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(onContentDirtyChange).not.toHaveBeenCalledWith(false);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
