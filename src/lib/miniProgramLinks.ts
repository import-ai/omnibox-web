import copy from 'copy-to-clipboard';
import type { TFunction } from 'i18next';
import { toast } from 'sonner';

function parseLink(value: string) {
  try {
    return new URL(value, window.location.href);
  } catch {
    return undefined;
  }
}

export function externalUrl(value: string): string | undefined {
  const url = parseLink(value);
  if (!url || url.origin === window.location.origin) return;
  if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
}

export async function copyExternalLink(url: string, t: TFunction) {
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    // Older web-views use execCommand and finally a selectable URL prompt.
    if (
      !copy(url, {
        format: 'text/plain',
        message: t('actions.copy_link_manually'),
      })
    ) {
      return;
    }
  }
  toast.success(t('actions.external_link_copied'));
}

export function embedLink(src: string, original?: string) {
  const url = parseLink(src);
  if (!src || !url || !['http:', 'https:'].includes(url.protocol)) return;
  const params = url.searchParams;
  if (
    url.hostname === 'player.bilibili.com' ||
    (url.hostname === 'www.bilibili.com' &&
      url.pathname === '/blackboard/webplayer/mbplayer.html')
  ) {
    const bvid = params.get('bvid');
    const aid = params.get('aid');
    const page = params.get('p') || params.get('page');
    const source = original && parseLink(original);
    if (
      source &&
      /^(www\.|m\.)?bilibili\.com$/.test(source.hostname) &&
      /^https?:$/.test(source.protocol) &&
      bvid &&
      source.pathname.match(/^\/video\/(BV[a-zA-Z0-9]+)/)?.[1] === bvid &&
      (source.searchParams.get('p') || '1') === (page || '1')
    ) {
      return { href: source.href, video: true };
    }
    const id =
      bvid && /^BV[a-zA-Z0-9]+$/.test(bvid)
        ? bvid
        : aid && /^\d+$/.test(aid)
          ? 'av' + aid
          : undefined;
    if (!id) return;
    const part = page && /^[1-9]\d*$/.test(page) ? '?p=' + page : '';
    return { href: 'https://www.bilibili.com/video/' + id + part, video: true };
  }

  if (url.hostname === 'www.youtube.com' && url.pathname.startsWith('/embed')) {
    const id = url.pathname.split('/')[2];
    if (!id && !params.has('list')) return;
    const watch = new URL(
      id ? 'https://www.youtube.com/watch' : 'https://www.youtube.com/playlist'
    );
    if (id) watch.searchParams.set('v', id);
    for (const key of ['list', 'index', 'start']) {
      const value = params.get(key);
      if (value) watch.searchParams.set(key === 'start' ? 't' : key, value);
    }
    return { href: watch.href, video: true };
  }
  return { href: url.href, video: false };
}
