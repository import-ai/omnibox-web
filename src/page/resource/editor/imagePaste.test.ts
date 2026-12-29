/** @jest-environment jsdom */
import { Editor, type JSONContent, Node } from '@tiptap/core';

import {
  expiredImagePlan,
  imagesForSave,
  interceptImagePaste,
  planImagePaste,
} from './imagePaste';
import { imageSource } from './imagePaths';
import { copyImageSources } from './imageSources';

jest.mock('mdast-util-from-markdown', () => {
  const { createRequire } = process.getBuiltinModule('node:module');
  return createRequire(__filename)('mdast-util-from-markdown');
});

const origin = 'https://local.test';
const from = origin + '/personal/source';
const dest = origin + '/team/dest';
const picture = 'TestImage0123456789abcdefghijklm.png';
const relative = 'attachments/' + picture;
const url = from + '/' + relative;
const receipt = {
  source_index: 0,
  import_id: '003c9471-674d-42b2-bfc6-db8e2737b712',
  target_attachment_id: 'new.png',
};
const image = (src: string) => ({ type: 'image', attrs: { src } });
const doc = (...nodes: JSONContent[]) => ({ type: 'doc', content: nodes });

describe('copy image destinations', () => {
  it('preserves formatting and code and strips private query data from the clipboard', () => {
    const input =
      '## Title\n![](' +
      relative +
      ')\n*caption*\n![alt](' +
      url +
      '?signature=private#part "title")';
    const tail =
      '\n[link](' +
      relative +
      ')\n~~~\n![](' +
      relative +
      ')\n~~~\n' +
      String.fromCharCode(96) +
      '![](' +
      relative +
      ')' +
      String.fromCharCode(96);
    expect(copyImageSources(input + tail, from)).toBe(
      '## Title\n![](' +
        url +
        ')\n*caption*\n![alt](' +
        url +
        ' "title")' +
        tail
    );
    expect(
      copyImageSources('![ref][a] [link][a]\n\n[a]: ' + relative, from)
    ).toBe('![ref](' + url + ') [link][a]\n\n[a]: ' + relative);
  });
  it('strips private data even from nested or shared reference definitions', () => {
    const input =
      '![photo][ref]\n\n[ref]: <' +
      url +
      '?x=private&amp;y=secret> "caption"\n\n![](' +
      url +
      '?x=private&amp;y=secret)';
    const clean = copyImageSources(input, from);
    expect(clean).not.toContain('private');
    expect(clean).not.toContain('secret');
    expect(clean).toContain('![photo](' + url + ')');
    expect(clean).toContain('[ref]: <' + url + '> "caption"');
  });
  it('keeps captions, sizes and other real sources in figures and JSON', () => {
    const html =
      '<figure><img src="' +
      relative +
      '" width="60"><figcaption>caption</figcaption></figure>';
    expect(copyImageSources(html, from)).toBe(html.replace(relative, url));
    const other = origin + '/other/doc/' + relative;
    const payload = doc(image(relative), image(other));
    expect(JSON.parse(copyImageSources(JSON.stringify(payload), from))).toEqual(
      doc(image(url), image(other))
    );
    expect(
      imageSource(
        '/api/v1/namespaces/other/resources/doc/' + relative,
        new URL(from)
      )
    ).toEqual({
      source_namespace_id: 'other',
      source_resource_id: 'doc',
      attachment_id: picture,
    });
  });
  it('ignores third party URLs, paths outside the attachment route, malformed IDs and ordinary text', () => {
    for (const raw of [
      'https://other.test/a/b/' + relative,
      '//local.test/a/b/' + relative,
      'https://u:p@local.test/a/b/' + relative,
      'data:image/png;base64,abcd',
      'attachments/../file',
      'attachments/a%2fb',
      '/public/share/' + relative + '/x',
    ]) {
      expect(imageSource(raw, new URL(from))).toBeNull();
    }
    expect(copyImageSources(relative, from)).toBe(relative);
  });
});
describe('paste and save', () => {
  it('groups repeated pictures but keeps all live references, metadata, captions and external URLs', () => {
    const external = image('https://cdn.test/icon.png');
    const plan = planImagePaste(
      doc(
        { ...image(url), content: [{ type: 'text', text: 'caption' }] },
        image(url),
        external
      ),
      dest
    )!;
    expect(plan.sources).toEqual([
      {
        source_namespace_id: 'personal',
        source_resource_id: 'source',
        attachment_id: picture,
      },
    ]);
    const pending = plan.resolve([receipt]);
    expect(JSON.stringify(pending)).toContain('#ob-image-import=');
    const saved = imagesForSave(pending);
    expect(saved.ids).toEqual([receipt.import_id]);
    expect(saved.document).toEqual(
      doc(
        {
          ...image('attachments/new.png'),
          content: [{ type: 'text', text: 'caption' }],
        },
        image('attachments/new.png'),
        external
      )
    );
    expect(imagesForSave(doc(external)).ids).toEqual([]);
    expect(plan.resolve(null)).toEqual(doc(external));
    expect(() => plan.resolve([])).toThrow();
  });
  it('reuses known local images and prepares only other documents in a mixed paste', () => {
    const local = dest + '/' + relative;
    const known = new Set([local, url]);
    const own = planImagePaste(
      doc(image(local), image(relative)),
      dest,
      known
    )!;
    expect(own.sources).toEqual([]);
    const saved = imagesForSave(own.resolve([]), dest);
    expect(saved.document).toEqual(doc(image(relative), image(relative)));
    expect(saved.ids).toEqual([]);
    const mixed = planImagePaste(doc(image(local), image(url)), dest, known)!;
    expect(mixed.previews).toEqual([url]);
    expect(imagesForSave(mixed.resolve(null), dest).document).toEqual(
      doc(image(relative))
    );
    expect(imagesForSave(mixed.resolve([receipt]), dest).document).toEqual(
      doc(image(relative), image('attachments/new.png'))
    );
  });
  it('checks legacy relative paths only against the destination; does not guess source by name', () => {
    const plan = planImagePaste(doc(image(relative)), dest)!;
    expect(plan.sources[0]).toEqual({
      source_namespace_id: 'team',
      source_resource_id: 'dest',
      attachment_id: picture,
    });
    expect(
      imagesForSave(
        plan.resolve([{ ...receipt, target_attachment_id: picture }])
      ).ids
    ).toEqual([]);
  });
  it('uses an actual ProseMirror selection and ignores delayed results after edits or teardown', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: [
        Node.create({ name: 'doc', topNode: true, content: 'block+' }),
        Node.create({
          name: 'paragraph',
          group: 'block',
          content: 'text*',
          renderHTML: () => ['p', 0],
        }),
        Node.create({ name: 'text', group: 'inline' }),
        Node.create({
          name: 'image',
          group: 'block',
          atom: true,
          addAttributes: () => ({ src: { default: null } }),
          parseHTML: () => [{ tag: 'img[src]' }],
          renderHTML: ({ HTMLAttributes }) => ['img', HTMLAttributes],
        }),
      ],
    });
    const capture = (html: string, files: unknown[] = []) => {
      const event = {
        clipboardData: {
          getData: (key: string) =>
            key === 'text/html' ? html : '![](' + url + ')',
          files,
        },
        preventDefault: jest.fn(),
        stopImmediatePropagation: jest.fn(),
      };
      const plan = interceptImagePaste(
        editor,
        event as unknown as ClipboardEvent,
        dest,
        () => doc(image(url))
      );
      if (plan) expect(event.preventDefault).toHaveBeenCalled();
      else expect(event.preventDefault).not.toHaveBeenCalled();
      return plan;
    };
    try {
      expect(capture('', [{}])).toBeNull();
      const old = capture('')!;
      editor.commands.insertContent('change');
      expect(old.insert([receipt])).toBe(false);
      const html = capture('<img src="' + url + '">')!;
      expect(html.insert([receipt])).toBe(true);
      expect(imagesForSave(editor.getJSON()).ids).toEqual([receipt.import_id]);
      const earlier = editor.getJSON();
      const stale = JSON.parse(
        JSON.stringify(earlier).replace('/new.png', '/new.png/1')
      );
      editor.commands.setContent(stale);
      const renewal = expiredImagePlan(editor, dest)!;
      expect(renewal.sources).toEqual(html.sources);
      expect(
        renewal.insert([
          {
            ...receipt,
            target_attachment_id: 'renewed.png',
            expires_at: new Date(Date.now() + 60000).toISOString(),
          },
        ])
      ).toBe(true);
      expect(expiredImagePlan(editor, dest)).toBeNull();
      expect(
        JSON.stringify(imagesForSave(editor.getJSON()).document)
      ).toContain('attachments/renewed.png');
      expect(renewal.insert(null)).toBe(false);
      const closed = capture('')!;
      editor.destroy();
      expect(closed.insert([receipt])).toBe(false);
    } finally {
      if (!editor.isDestroyed) editor.destroy();
    }
  });
});
