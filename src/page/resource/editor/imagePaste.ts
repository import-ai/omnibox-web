import type { Editor, JSONContent } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

import {
  attachmentUrl,
  draftMarker,
  type ImageSource,
  imageSource,
  imageTargets,
  type PreparedImage,
} from './imagePaths';

// Only an image node in a paste can introduce a pending attachment. The
// fragment stays in the editor (including undo) and is not part of the GET.
export function pastedImages(
  doc: JSONContent,
  linkBase: string,
  local: ReadonlySet<string> = new Set()
) {
  const base = new URL(linkBase);
  let found = false;
  const visit = (node: JSONContent): JSONContent => {
    const src = node.attrs?.src;
    if (node.type === 'image' && typeof src === 'string') {
      if (base.pathname === '/' && /^(?:\.\/)?attachments\//.test(src))
        throw new Error('Missing source document');
      const source = imageSource(src, base);
      if (!source) return node;
      found = true;
      const url = attachmentUrl(source, base.origin);
      const own = local.has(url) && url.startsWith(base.href + '/attachments/');
      return {
        ...node,
        attrs: { ...node.attrs, src: own ? url : url + draftMarker },
      };
    }
    return node.content ? { ...node, content: node.content.map(visit) } : node;
  };
  const next = visit(doc);
  return found ? next : null;
}

// Pasting is synchronous. Network I/O starts only on the normal Save action,
// so typing, undo and an immediate save cannot race a late clipboard callback.
export function interceptImagePaste(
  editor: Editor,
  event: ClipboardEvent,
  linkBase: string,
  parse: (text: string) => JSONContent
) {
  const clipboard = event.clipboardData;
  if (
    !clipboard ||
    editor.isDestroyed ||
    !editor.isEditable ||
    editor.isActive('codeBlock') ||
    clipboard.files?.length
  )
    return false;
  const text = clipboard.getData('text/plain');
  // Copy Body writes Markdown. Leave rich HTML and file pastes to the
  // editor, and never promote HTML-only images to document attachments.
  if (!text.includes('attachments/')) return false;
  const doc = parse(text);
  const local = new Set<string>();
  const base = new URL(linkBase);
  editor.state.doc.descendants(node => {
    const src = node.attrs.src;
    if (
      node.type.name !== 'image' ||
      typeof src !== 'string' ||
      src.includes(draftMarker)
    )
      return;
    const known = imageSource(src, base);
    if (known) local.add(attachmentUrl(known, base.origin));
  });
  const preview = pastedImages(doc, linkBase, local);
  if (!preview?.content?.length) return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  const { from, to } = editor.state.selection;
  if (
    !editor
      .chain()
      .insertContentAt({ from, to }, preview.content, {
        errorOnInvalidContent: true,
      })
      .command(({ tr }) => {
        // With no following text block, ProseMirror selects the image it
        // just inserted. A second paste would replace the first one.
        const { selection } = tr;
        const paragraph = tr.doc.type.schema.nodes.paragraph;
        if (
          selection instanceof NodeSelection &&
          selection.node.type.name === 'image' &&
          selection.to === tr.doc.content.size &&
          paragraph &&
          tr.doc.canReplaceWith(tr.doc.childCount, tr.doc.childCount, paragraph)
        ) {
          const end = selection.to;
          tr.insert(end, paragraph.create());
          tr.setSelection(TextSelection.create(tr.doc, end + 1));
        }
        return true;
      })
      .focus()
      .run()
  )
    throw new Error('Paste rejected');
  return true;
}

// Prepare the current snapshot, not the original clipboard. Only pending
// images are imported; a paste undone before Save cannot create attachments.
export function imagesForSave(doc: JSONContent, linkBase: string) {
  const base = new URL(linkBase);
  const sources: ImageSource[] = [];
  const indexes = new Map<string, number>();
  const ids = new Set<string>();
  const map = (
    node: JSONContent,
    targets?: Map<number, string>
  ): JSONContent => {
    const src = node.attrs?.src;
    if (node.type !== 'image' || typeof src !== 'string') {
      return node.content
        ? { ...node, content: node.content.map(child => map(child, targets)) }
        : node;
    }
    const source = imageSource(src, base);
    const pending = src.endsWith(draftMarker);
    if (!source) {
      if (pending) throw new Error('Missing image source');
      return node;
    }
    const url = attachmentUrl(source, base.origin);
    const replace = (id: string) => ({
      ...node,
      attrs: { ...node.attrs, src: 'attachments/' + id },
    });
    // Drafts cached by earlier builds can have a still-valid receipt.
    const old =
      /#ob-image-import=([0-9a-f-]{36})\/([a-z0-9_-]+(?:\.[a-z0-9]{1,10})?)(?:\/(\d{1,15}))?$/i.exec(
        src
      );
    if (old && (!old[3] || Number(old[3]) > Date.now() + 30000)) {
      ids.add(old[1]);
      return replace(old[2]);
    }
    if (!pending && !old) {
      return src === url && url.startsWith(linkBase + '/attachments/')
        ? replace(source.attachment_id)
        : node;
    }
    if (!indexes.has(url)) {
      indexes.set(url, sources.length);
      sources.push(source);
    }
    if (!targets) return node;
    const id = targets.get(indexes.get(url)!);
    if (!id) throw new Error('Missing image mapping');
    return replace(id);
  };
  const document = map(doc);
  if (sources.length > 64) throw new Error('Too many pasted images');
  return {
    sources,
    hasImports: sources.length > 0 || ids.size > 0,
    resolve(items: PreparedImage[] = []) {
      const targets = imageTargets(items, sources.length);
      const saved = targets.size ? map(document, targets) : document;
      return {
        document: saved,
        ids: [...new Set([...ids, ...items.map(item => item.import_id)])],
      };
    },
  };
}
