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
