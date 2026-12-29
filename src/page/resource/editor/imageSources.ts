import { fromMarkdown } from 'mdast-util-from-markdown';

import { attachmentUrl, imageSource } from './imagePaths';

// Rewrite destinations by source offset. Re-serializing the entire Markdown
// tree would change whitespace, inline styles, lists and code samples.
export function rewriteImageSources(
  text: string,
  rewrite: (src: string) => string
): string {
  if (!text.includes('attachments/')) return text;
  if (text.trimStart().startsWith('{')) {
    let obj;
    try {
      obj = JSON.parse(text);
    } catch {
      /* Markdown starting with a brace. */
    }
    if (obj?.type === 'doc' && Array.isArray(obj.content)) {
      let changed = false;
      const visit = (node: {
        type?: string;
        attrs?: { src?: string };
        content?: typeof obj.content;
      }) => {
        if (node.type === 'image' && typeof node.attrs?.src === 'string') {
          const value = rewrite(node.attrs.src);
          if (value !== node.attrs.src) {
            node.attrs.src = value;
            changed = true;
          }
        }
        if (Array.isArray(node.content)) node.content.forEach(visit);
      };
      visit(obj);
      return changed ? JSON.stringify(obj) : text;
    }
  }
  const edits: { start: number; end: number; value: string }[] = [];
  type Node = {
    type: string;
    url?: string;
    identifier?: string;
    children?: Node[];
    position?: { start: { offset?: number }; end: { offset?: number } };
  };
  const tree = fromMarkdown(text);
  const definitions = new Map<string, string>();
  const references = new Set<string>();
  function collect(node: Node) {
    if (node.identifier) {
      if (
        node.type === 'definition' &&
        node.url &&
        !definitions.has(node.identifier)
      )
        definitions.set(node.identifier, node.url);
      if (node.type === 'imageReference') references.add(node.identifier);
    }
    node.children?.forEach(collect);
  }
  collect(tree);
  function visit(node: Node) {
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (
      start !== undefined &&
      end !== undefined &&
      (['image', 'imageReference', 'html'].includes(node.type) ||
        (node.type === 'definition' &&
          node.identifier &&
          references.has(node.identifier)))
    ) {
      const part = text.slice(start, end);
      let value = part;
      if (node.type === 'definition') {
        // Inlining an image reference must not leave a private query or
        // draft marker in the original definition elsewhere on the clipboard.
        if (node.url && /[?#]/.test(node.url)) {
          const clean = rewrite(node.url);
          if (clean !== node.url)
            value = part.replace(
              /(\]:\s*<?)([^\s>]+)/,
              (_, prefix) => prefix + clean
            );
        }
      } else if (node.type === 'html') {
        value = part.replace(
          /(<img\b[^>]*?\ssrc\s*=\s*)(["'])([^"']+)\2/gi,
          (_, prefix, quote, url) => prefix + quote + rewrite(url) + quote
        );
      } else if (node.type === 'imageReference' && node.identifier) {
        // A definition can be shared with a normal link. Inline just the image.
        const src = definitions.get(node.identifier);
        if (src) {
          const replacement = rewrite(src);
          if (replacement !== src)
            value = part.replace(
              /(\])(?:\[[^\]]*\])?$/,
              '](' + replacement + ')'
            );
        }
      } else {
        value = part.replace(/(\]\(\s*<?)([^>\s)]+)/, (whole, prefix, url) =>
          node.url && (url === node.url || url.includes('&amp;'))
            ? prefix + rewrite(url)
            : whole
        );
      }
      if (value !== part) edits.push({ start, end, value });
    }
    node.children?.forEach(visit);
  }
  visit(tree);
  const parts: string[] = [];
  let cursor = 0;
  for (const { start, end, value } of edits) {
    parts.push(text.slice(cursor, start), value);
    cursor = end;
  }
  parts.push(text.slice(cursor));
  return parts.join('');
}

// Older servers do not advertise imports. Only block actual internal
// images; a code example, normal link or external image is still copyable.
export function hasAttachmentImages(text: string, linkBase: string): boolean {
  const base = new URL(linkBase);
  let found = false;
  rewriteImageSources(text, raw => {
    if (imageSource(raw, base)) found = true;
    return raw;
  });
  return found;
}

export function copyImageSources(text: string, linkBase?: string): string {
  if (!linkBase || !text.includes('attachments/')) return text;
  const base = new URL(linkBase);
  return rewriteImageSources(text, raw => {
    const source = imageSource(raw, base);
    return source ? attachmentUrl(source, base.origin) : raw;
  });
}
