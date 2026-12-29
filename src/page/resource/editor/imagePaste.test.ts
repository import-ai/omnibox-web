/** @jest-environment jsdom */
import { Editor, type JSONContent, Node } from '@tiptap/core';

import { imagesForSave, interceptImagePaste, pastedImages } from './imagePaste';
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
describe('automatic paste and save', () => {
  it('previews repeated pictures immediately and resolves only live sources in order', () => {
    const external = image('https://cdn.test/icon.png');
    const figure = {
      ...image(url),
      content: [{ type: 'text', text: 'caption' }],
    };
    const other = from + '/attachments/second.png';
    const pasted = pastedImages(
      doc(figure, image(other), image(url), external),
      dest
    )!;
    expect(pasted.content?.[0]?.attrs?.src).toBe(url + '#ob-draft-image');
    const plan = imagesForSave(pasted, dest);
    expect(plan.sources).toEqual([
      {
        source_namespace_id: 'personal',
        source_resource_id: 'source',
        attachment_id: picture,
      },
      {
        source_namespace_id: 'personal',
        source_resource_id: 'source',
        attachment_id: 'second.png',
      },
    ]);
    const second = {
      ...receipt,
      source_index: 1,
      import_id: '338d95ac-1fb5-4f67-b037-d47799a1e993',
      target_attachment_id: 'second-copy.png',
    };
    const saved = plan.resolve([second, receipt]);
    expect(new Set(saved.ids)).toEqual(
      new Set([receipt.import_id, second.import_id])
    );
    expect(saved.document).toEqual(
      doc(
        { ...figure, attrs: { src: 'attachments/new.png' } },
        image('attachments/second-copy.png'),
        image('attachments/new.png'),
        external
      )
    );
    expect(() => plan.resolve([receipt])).toThrow();
    expect(() => plan.resolve([receipt, receipt])).toThrow();
    expect(() =>
      plan.resolve([receipt, { ...second, target_attachment_id: '../x' }])
    ).toThrow();
    expect(() =>
      plan.resolve([receipt, { ...second, import_id: 'invalid' }])
    ).toThrow();
    expect(() =>
      plan.resolve([receipt, { ...second, expires_at: '2000-01-01' }])
    ).toThrow();
    expect(imagesForSave(doc(external), dest).hasImports).toBe(false);
    expect(imagesForSave(doc(pasted.content![0]), dest).sources).toHaveLength(
      1
    );
    expect(imagesForSave(doc(), dest).resolve().ids).toEqual([]);
  });

  it('keeps known local images and prepares only foreign images in a mixed paste', () => {
    const local = dest + '/' + relative;
    const known = new Set([local, url]);
    const own = pastedImages(doc(image(local), image(relative)), dest, known)!;
    expect(imagesForSave(own, dest).resolve()).toEqual({
      document: doc(image(relative), image(relative)),
      ids: [],
    });
    const mixed = imagesForSave(
      pastedImages(doc(image(local), image(url)), dest, known)!,
      dest
    );
    expect(mixed.sources).toHaveLength(1);
    expect(mixed.resolve([receipt]).document).toEqual(
      doc(image(relative), image('attachments/new.png'))
    );
  });

  it('checks an unknown relative path only against the destination, not a guessed source', () => {
    const preview = pastedImages(doc(image(relative)), dest)!;
    const plan = imagesForSave(preview, dest);
    expect(plan.sources[0]).toEqual({
      source_namespace_id: 'team',
      source_resource_id: 'dest',
      attachment_id: picture,
    });
    expect(
      plan.resolve([{ ...receipt, target_attachment_id: picture }]).document
    ).toEqual(doc(image(relative)));
  });

  it('refreshes an old cached receipt on Save without a second user action', () => {
    const old = image(
      url + '#ob-image-import=' + receipt.import_id + '/expired.png/1'
    );
    const plan = imagesForSave(doc(old), dest);
    expect(plan.sources).toHaveLength(1);
    expect(plan.resolve([receipt]).document).toEqual(
      doc(image('attachments/new.png'))
    );
    expect(imagesForSave(doc(image(url)), dest).sources).toEqual([]);
    expect(
      imagesForSave(
        doc(
          image(
            'https://other.test/ns/doc/attachments/a.png#ob-image-import=' +
              receipt.import_id +
              '/x.png'
          )
        ),
        dest
      ).hasImports
    ).toBe(false);
  });

  it('leaves code, outside images and file pastes alone and inserts at the live selection', () => {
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
    const capture = (
      html: string,
      files: unknown[] = [],
      body = doc(image(url)),
      plain = '![](' + url + ')'
    ) => {
      const event = {
        clipboardData: {
          getData: (key: string) => (key === 'text/html' ? html : plain),
          files,
        },
        preventDefault: jest.fn(),
        stopImmediatePropagation: jest.fn(),
      };
      const inserted = interceptImagePaste(
        editor,
        event as unknown as ClipboardEvent,
        dest,
        () => body
      );
      expect(event.preventDefault).toHaveBeenCalledTimes(inserted ? 1 : 0);
      return inserted;
    };
    try {
      expect(capture('', [{}])).toBe(false);
      expect(
        capture(
          '<img hidden src="' + url + '">',
          [],
          doc(image(url)),
          'plain text'
        )
      ).toBe(false);
      expect(
        capture(
          '',
          [],
          doc({ type: 'codeBlock', content: [{ type: 'text', text: url }] })
        )
      ).toBe(false);
      expect(
        capture(
          '',
          [],
          doc(image('https://example.org/a/b/attachments/file.png'))
        )
      ).toBe(false);
      expect(capture('')).toBe(true);
      expect(
        editor
          .getJSON()
          .content?.some(n => n.attrs?.src === url + '#ob-draft-image')
      ).toBe(true);
      expect(capture('<img src="' + url + '">')).toBe(true);
      const plan = imagesForSave(editor.getJSON(), dest);
      expect(plan.sources).toHaveLength(1);
      expect(
        plan
          .resolve([receipt])
          .document.content?.filter(n => n.type === 'image')
      ).toHaveLength(2);
      editor.commands.clearContent();
      expect(imagesForSave(editor.getJSON(), dest).hasImports).toBe(false);
      const local = dest + '/' + relative;
      editor.commands.setContent(doc(image(local), { type: 'paragraph' }));
      editor.commands.setTextSelection(2);
      expect(capture('', [], doc(image(local)))).toBe(true);
      expect(imagesForSave(editor.getJSON(), dest).hasImports).toBe(false);
      expect(
        editor.getJSON().content?.filter(n => n.type === 'image')
      ).toHaveLength(2);
    } finally {
      editor.destroy();
    }
  });
});
