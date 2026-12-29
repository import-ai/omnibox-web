/** @jest-environment jsdom */
import copy from 'copy-to-clipboard';
import type { TFunction } from 'i18next';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { toast } from 'sonner';

import { UrlAttribute } from '@/components/attributes/UrlAttribute';
import { embedLink } from '@/lib/miniProgramLinks';

import { miniProgramEditorProps } from './MiniProgramEmbed';

jest.mock('copy-to-clipboard', () => jest.fn());
jest.mock('sonner', () => ({ toast: { success: jest.fn() } }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const original = 'https://www.bilibili.com/video/BV1abc?p=3&from=share';
const resource = { attrs: { url: original } };
const t = ((key: string) => key) as TFunction;
const environment = window as Window & { __wxjs_environment?: string };

afterEach(() => {
  delete environment.__wxjs_environment;
  jest.clearAllMocks();
});

it('keeps normal web embeds and source links', () => {
  expect(miniProgramEditorProps(resource, t)).toEqual({});
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() => root.render(<UrlAttribute url={original} />));
  expect(container.querySelector('a')?.href).toBe(original);
  act(() => root.unmount());
});

it('copies the source, intercepts external links and preserves internal navigation', () => {
  environment.__wxjs_environment = 'miniprogram';
  const source =
    'https://www.xiaohongshu.com/discovery/item/abc?source=share&x=2';
  const container = document.createElement('div');
  const root = createRoot(container);
  act(() => root.render(<UrlAttribute url={source} />));
  expect(container.querySelector('a')).toBeNull();
  jest.mocked(copy).mockReturnValue(false);
  container.querySelector('button')!.click();
  expect(copy).toHaveBeenCalledWith(
    source,
    expect.objectContaining({ message: 'actions.copy_link_manually' })
  );
  expect(toast.success).not.toHaveBeenCalled();
  const { onOpenLink } = miniProgramEditorProps(resource, t);
  expect(onOpenLink!('/resource/1')).toBe(false);
  expect(onOpenLink!(source)).toBe(true);
  expect(copy).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
});

it('copies the matching video URL without mounting the player', () => {
  environment.__wxjs_environment = 'miniprogram';
  const { renderIframe } = miniProgramEditorProps(resource, t);
  const container = document.createElement('div');
  const root = createRoot(container);
  const src = '//player.bilibili.com/player.html?bvid=BV1abc&p=3&autoplay=0';
  act(() => root.render(renderIframe!({ src, title: 'Video' })));
  expect(container.querySelector('iframe')).toBeNull();
  jest.mocked(copy).mockReturnValue(true);
  container.querySelector('button')!.click();
  expect(copy).toHaveBeenCalledWith(original, expect.anything());
  expect(toast.success).toHaveBeenCalledWith('actions.external_link_copied');
  act(() => root.unmount());
});

it('preserves the embedded part and handles historical player URLs', () => {
  expect(
    embedLink('//player.bilibili.com/player.html?bvid=BV1abc&p=2', original)
      ?.href
  ).toBe('https://www.bilibili.com/video/BV1abc?p=2');
  expect(
    embedLink(
      'https://www.bilibili.com/blackboard/webplayer/mbplayer.html?aid=123&page=4'
    )?.href
  ).toBe('https://www.bilibili.com/video/av123?p=4');
  expect(embedLink('javascript:alert(1)')).toBeUndefined();
});

it('falls back when the web-view rejects clipboard access', async () => {
  environment.__wxjs_environment = 'miniprogram';
  const writeText = jest.fn().mockRejectedValue(new Error('denied'));
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  try {
    jest.mocked(copy).mockReturnValue(false);
    miniProgramEditorProps(resource, t).onOpenLink!(original);
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith(original);
    expect(copy).toHaveBeenCalledWith(
      original,
      expect.objectContaining({ message: 'actions.copy_link_manually' })
    );
    expect(toast.success).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(navigator, 'clipboard');
  }
});
