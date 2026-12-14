import { getEditorTranslations } from '@import-ai/omnibox-editor';
import { type RefObject, useEffect } from 'react';

import { trackProductAction } from '@/lib/buttonInteraction';

type Labels = ReturnType<typeof getEditorTranslations>;
const commands: Record<string, readonly (keyof Labels)[]> = {
  editor_format: [
    'bold',
    'italic',
    'strike',
    'underline',
    'code',
    'subscript',
    'superscript',
  ],
  editor_format_reset: ['resetFormatting'],
  editor_block: [
    'text',
    'heading1',
    'heading2',
    'heading3',
    'heading4',
    'heading5',
    'heading6',
    'bulletList',
    'orderedList',
    'taskList',
    'blockquote',
    'codeBlock',
  ],
  editor_link: ['link', 'applyLink', 'removeLink'],
  editor_image: ['addImage', 'image'],
  editor_emoji: ['emoji', 'addEmoji'],
  editor_mention: ['mention', 'addMention'],
  editor_comment: ['addComment'],
  editor_block_copy: ['copyToClipboard'],
  editor_block_duplicate: ['duplicateNode'],
  editor_block_delete: ['delete'],
  editor_block_move: ['moveUp', 'moveDown'],
  editor_anchor_copy: ['copyAnchorLink'],
  editor_align: ['alignLeft', 'alignRight', 'alignCenter', 'alignJustify'],
  editor_image_align: ['imageAlignLeft', 'imageAlignRight', 'imageAlignCenter'],
  editor_image_caption: ['imageCaption', 'addCaption'],
  editor_image_download: ['imageDownload'],
  editor_table_insert: [
    'insertRowAbove',
    'insertRowBelow',
    'insertColumnLeft',
    'insertColumnRight',
  ],
  editor_table_remove: ['deleteRow', 'deleteColumn'],
  editor_table_duplicate: ['duplicateRow', 'duplicateColumn'],
  editor_table_move: [
    'moveRowUp',
    'moveRowDown',
    'moveColumnLeft',
    'moveColumnRight',
  ],
  editor_table_sort: [
    'sortRowAsc',
    'sortRowDesc',
    'sortColumnAsc',
    'sortColumnDesc',
  ],
  editor_table_merge_split: ['mergeCells', 'splitCell'],
  editor_table_header: ['headerRow', 'headerColumn'],
  editor_table_clear: ['clearRowContents', 'clearColumnContents'],
  editor_table_width: ['fitToWidth'],
};

// The editor package renders its menus in portals. Use its own localized
// command labels; never include selected document text or menu text in events.
export function useEditorButtonTracking(
  root: RefObject<HTMLDivElement | null>,
  locale: string,
  editable: boolean
) {
  useEffect(() => {
    const labels = getEditorTranslations(locale);
    const actions = new Map<string, { action: string; command: string }>();
    for (const [action, keys] of Object.entries(commands)) {
      for (const key of keys)
        actions.set(labels[key], { action, command: key });
    }
    for (const [key, label] of Object.entries(labels)) {
      if (
        /^(default|gray|brown|orange|yellow|green|blue|purple|pink|red)(Text|Background)Color$/.test(
          key
        )
      ) {
        actions.set(label, {
          action: key.includes('Background')
            ? 'editor_highlight'
            : 'editor_color',
          command: key.replace(/(Text|Background)Color$/, ''),
        });
      }
    }
    function click(event: MouseEvent) {
      const target = event.target;
      if (
        !(target instanceof Element) ||
        !root.current ||
        target.closest(':disabled,[aria-disabled="true"]')
      )
        return;
      const local = root.current.contains(target);
      const portal = target.closest(
        '.tiptap-menu-content,.tiptap-dropdown-menu,[data-radix-popper-content-wrapper],[data-selector^="tiptap-"]'
      );
      if (!local && !(editable && portal)) return;
      const toc = target.closest<HTMLElement>('.tiptap-table-of-contents-item');
      if (toc) {
        const id = toc.getAttribute('href')?.slice(1);
        const heading = id && document.getElementById(id);
        const level = heading && /^H([1-6])$/.exec(heading.tagName)?.[1];
        return trackProductAction('product:toc_jump', {
          heading_level: level ? Number(level) : undefined,
        });
      }
      if (target.closest('.code-block-node__copy'))
        return trackProductAction('product:code_copy');
      if (local && target.closest('a[href]'))
        return trackProductAction('product:content');
      if (!editable) return;
      const control = target.closest(
        '.tiptap-button,.tiptap-menu-item,.tiptap-menu-item-radio'
      );
      if (!control) return;
      const label =
        control.getAttribute('aria-label') ||
        control.querySelector('.tiptap-button-text')?.textContent ||
        control.textContent;
      const command = label && actions.get(label.trim());
      if (!command) return;
      const value = command.command;
      trackProductAction('product:' + command.action, {
        format: value,
        block_type: value,
        alignment: value.replace(/^(imageAlign|align)/, '').toLowerCase(),
        color: value,
        direction: /Asc$/.test(value)
          ? 'asc'
          : /Desc$/.test(value)
            ? 'desc'
            : value === 'moveUp'
              ? 'up'
              : 'down',
        action: value,
        axis: /row/i.test(value) ? 'row' : 'column',
      });
    }
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, [editable, locale, root]);
}
