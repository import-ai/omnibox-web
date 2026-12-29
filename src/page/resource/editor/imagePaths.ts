export interface ImageSource {
  source_namespace_id: string;
  source_resource_id: string;
  attachment_id: string;
}

export function attachmentUrl(source: ImageSource, origin: string) {
  return (
    origin +
    '/' +
    source.source_namespace_id +
    '/' +
    source.source_resource_id +
    '/attachments/' +
    source.attachment_id
  );
}

// Resolve only resource attachments on this installation. Share URLs, signed
// downloads, arbitrary hosts and ordinary links are not import capabilities.
export function imageSource(raw: string, base: URL): ImageSource | null {
  const relative = /^(?:\.\/)?attachments\//.test(raw);
  if (!relative && !/^(?:https?:\/\/|\/(?!\/))/i.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, base.href + '/');
  } catch {
    return null;
  }
  if (url.origin !== base.origin || url.username || url.password) return null;
  const matched =
    /^(?:\/api\/v1\/namespaces\/([A-Za-z0-9_-]+)\/resources\/([A-Za-z0-9_-]+)|\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+))\/attachments\/([A-Za-z0-9_-]+(?:\.[A-Za-z0-9]{1,10})?)$/.exec(
      url.pathname
    );
  if (!matched) return null;
  return {
    source_namespace_id: matched[1] || matched[3],
    source_resource_id: matched[2] || matched[4],
    attachment_id: matched[5],
  };
}

export const draftMarker = '#ob-draft-image';

export interface PreparedImage {
  source_index: number;
  target_attachment_id: string;
  import_id: string;
  expires_at?: string;
}

// Never resolve by array position or accept an incomplete mapping.
export function imageTargets(items: PreparedImage[], count: number) {
  if (!Array.isArray(items) || items.length !== count)
    throw new Error('Missing image');
  const targets = new Map<number, string>();
  for (const item of items) {
    const index = item?.source_index;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= count ||
      targets.has(index) ||
      typeof item.import_id !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(item.import_id) ||
      typeof item.target_attachment_id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}(?:\.[a-zA-Z0-9]{1,10})?$/.test(
        item.target_attachment_id
      ) ||
      (item.expires_at !== undefined &&
        !(Date.parse(item.expires_at) > Date.now()))
    )
      throw new Error('Invalid image mapping');
    targets.set(index, item.target_attachment_id);
  }
  return targets;
}
