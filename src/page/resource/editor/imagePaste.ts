import type { Editor, JSONContent } from '@tiptap/core';
import { DOMParser as SchemaParser } from '@tiptap/pm/model';

import { attachmentUrl, type ImageSource, imageSource } from './imagePaths';

export interface PreparedImage {
  source_index: number;
  target_attachment_id: string;
  import_id: string;
  expires_at?: string;
}
export interface ImagePaste {
  sources: ImageSource[];
  previews: string[];
  insert: (items: PreparedImage[] | null) => boolean;
}

function mapImages(
  node: JSONContent,
  map: (src: string) => string | null
): JSONContent | null {
  if (node.type === 'image' && typeof node.attrs?.src === 'string') {
    const src = map(node.attrs.src);
    return src === null ? null : { ...node, attrs: { ...node.attrs, src } };
  }
  if (!node.content) return node;
  return {
    ...node,
    content: node.content
      .map(n => mapImages(n, map))
      .filter((n): n is JSONContent => n !== null),
  };
}

const marker = '#ob-image-import=';
const ticket =
  /^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/([a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9]{1,10})?)(?:\/(\d{1,15}))?$/i;

function imageTicket(src: string, base?: URL) {
  const index = src.indexOf(marker);
  if (index < 0 || (base && !imageSource(src, base))) return null;
  return ticket.exec(src.slice(index + marker.length));
}

// Fragments stay local to the editor and its undo/draft history. Only live
// image nodes contribute import IDs. Never send the source URL in the body.
export function imagesForSave(doc: JSONContent, linkBase?: string) {
  const base = linkBase ? new URL(linkBase) : undefined;
  const ids = new Set<string>();
  const document = mapImages(doc, src => {
    const match = imageTicket(src, base);
    if (!match) {
      // A verified, already local image needs no import receipt. Do not
      // persist its editor-only absolute preview URL.
      if (base && src.startsWith(base.href + '/attachments/')) {
        const own = imageSource(src, base);
        if (own && src === attachmentUrl(own, base.origin))
          return 'attachments/' + own.attachment_id;
      }
      return src;
    }
    ids.add(match[1]);
    return 'attachments/' + match[2];
  })!;
  return { document, ids: [...ids] };
}

export function planImagePaste(
  doc: JSONContent,
  linkBase: string,
  local: ReadonlySet<string> = new Set()
) {
  const base = new URL(linkBase);
  const sources: ImageSource[] = [];
  const previews: string[] = [];
  const indexes = new Map<string, number>();
  let hasLocal = false;
  const nodes = mapImages(doc, src => {
    const source = imageSource(src, base);
    if (!source) return src;
    const url = attachmentUrl(source, base.origin);
    if (local.has(url) && url.startsWith(base.href + '/attachments/')) {
      hasLocal = true;
      return url;
    }
    if (!indexes.has(url)) {
      indexes.set(url, sources.length);
      sources.push(source);
      previews.push(url);
    }
    return url;
  })!;
  if (!sources.length && !hasLocal) return null;
  return {
    sources,
    previews,
    resolve(items: PreparedImage[] | null) {
      const results = new Map(items?.map(item => [item.source_index, item]));
      return mapImages(nodes, src => {
        const index = indexes.get(src);
        if (index === undefined) return src;
        if (items === null) return null;
        const item = results.get(index);
        if (
          !item ||
          !ticket.test(item.import_id + '/' + item.target_attachment_id)
        )
          throw new Error('Invalid image response');
        if (src === base.href + '/attachments/' + item.target_attachment_id)
          return src;
        const expiry = item.expires_at && Date.parse(item.expires_at);
        if (item.expires_at && (!expiry || expiry <= Date.now()))
          throw new Error('Expired image response');
        return (
          src +
          marker +
          item.import_id +
          '/' +
          item.target_attachment_id +
          (expiry ? '/' + expiry : '')
        );
      })!;
    },
  };
}

// Never renew on load or while autosaving. On explicit save, re-confirm just
// the expired nodes; update their attrs in place so selections and marks survive.
export function expiredImagePlan(
  editor: Editor,
  linkBase: string
): ImagePaste | null {
  const base = new URL(linkBase);
  const initial = editor.state.doc;
  const nodes: { pos: number; size: number; attrs: Record<string, unknown> }[] =
    [];
  initial.descendants((node, pos) => {
    if (node.type.name !== 'image' || typeof node.attrs.src !== 'string')
      return;
    const match = imageTicket(node.attrs.src, base);
    if (match?.[3] && Number(match[3]) <= Date.now() + 30000)
      nodes.push({ pos, size: node.nodeSize, attrs: node.attrs });
  });
  if (!nodes.length) return null;
  const plan = planImagePaste(
    {
      type: 'doc',
      content: nodes.map(({ attrs }) => ({ type: 'image', attrs })),
    },
    linkBase
  );
  if (!plan) return null;
  return {
    sources: plan.sources,
    previews: plan.previews,
    insert(items) {
      if (
        editor.isDestroyed ||
        !editor.isEditable ||
        !editor.state.doc.eq(initial)
      )
        return false;
      const resolved = plan.resolve(items).content;
      const tr = editor.state.tr;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const { pos, size, attrs } = nodes[i];
        if (items === null) tr.delete(pos, pos + size);
        else
          tr.setNodeMarkup(pos, undefined, {
            ...attrs,
            src: resolved?.[i].attrs?.src,
          });
      }
      editor.view.dispatch(tr);
      return true;
    },
  };
}

// Intercept only parsed image-bearing pastes. File uploads, code blocks and
// ordinary Markdown continue to use the editor's original paste handlers.
export function interceptImagePaste(
  editor: Editor,
  event: ClipboardEvent,
  linkBase: string,
  parse: (text: string) => JSONContent
) {
  const clipboard = event.clipboardData;
  if (
    !clipboard ||
    !editor.isEditable ||
    editor.isActive('codeBlock') ||
    clipboard.files?.length
  )
    return null;
  const text = clipboard.getData('text/plain');
  const html = clipboard.getData('text/html');
  if (!text.includes('attachments/') && !html.includes('attachments/'))
    return null;
  let doc: JSONContent;
  if (html.includes('attachments/') && /<img\b/i.test(html)) {
    const template = editor.view.dom.ownerDocument.createElement('template');
    template.innerHTML = html;
    doc = SchemaParser.fromSchema(editor.schema)
      .parse(template.content)
      .toJSON();
  } else {
    doc = parse(text);
  }
  // A raw clipboard path alone does not prove that this document owns
  // the image. Only fast-path images already present in this document.
  const base = new URL(linkBase);
  const local = new Set<string>();
  editor.state.doc.descendants(node => {
    const src = node.attrs.src;
    if (
      node.type.name !== 'image' ||
      typeof src !== 'string' ||
      src.includes(marker)
    )
      return;
    const known = imageSource(src, base);
    if (known) local.add(attachmentUrl(known, base.origin));
  });
  const plan = planImagePaste(doc, linkBase, local);
  if (!plan) return null;
  event.preventDefault();
  event.stopImmediatePropagation();
  const { doc: original, selection } = editor.state;
  return {
    sources: plan.sources,
    previews: plan.previews,
    insert(items: PreparedImage[] | null) {
      if (
        editor.isDestroyed ||
        !editor.isEditable ||
        !editor.state.doc.eq(original)
      )
        return false;
      const content = plan.resolve(items).content;
      if (!content?.length) return true;
      return editor
        .chain()
        .insertContentAt({ from: selection.from, to: selection.to }, content, {
          errorOnInvalidContent: true,
        })
        .focus()
        .run();
    },
  } satisfies ImagePaste;
}
