/** @jest-environment jsdom */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { Member } from '@/interface';
import { http } from '@/lib/request';

import AddMember from './AddMember';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/lib/request', () => ({
  http: { post: jest.fn().mockResolvedValue({}) },
}));

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  HTMLElement.prototype.scrollIntoView = jest.fn();
});

const members: Member[] = ['Alice', 'Bob'].map(username => ({
  id: username,
  user_id: username.toLowerCase(),
  username,
  email: null,
  role: 'member',
  permission: 'can_view',
}));

const input = () =>
  document.querySelector<HTMLInputElement>('[role="combobox"]')!;
const options = () =>
  Array.from(
    document.querySelectorAll('[role="option"]'),
    item => item.textContent
  );
const button = (label: string) =>
  Array.from(document.querySelectorAll('button')).find(
    item => item.textContent === label
  )!;

describe('AddMember', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
    await act(async () =>
      root.render(
        <AddMember
          data={members}
          group_id="group"
          namespace_id="space"
          refetch={jest.fn()}
        />
      )
    );
    await act(async () => button('manage.add_member').click());
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  it('keeps matching candidates visible when the search field loses and regains focus', async () => {
    expect(document.activeElement).toBe(input());
    expect(options()).toEqual(['Alice', 'Bob']);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!;
      setter.call(input(), 'bob');
      input().dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(options()).toEqual(['Bob']);
    await act(async () => input().blur());
    expect(options()).toEqual(['Bob']);
    await act(async () => input().focus());
    expect(options()).toEqual(['Bob']);
  });

  it('keeps focus in the search field when pressing the empty input area', async () => {
    await act(async () => input().blur());
    const press = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      input().parentElement!.dispatchEvent(press);
    });
    expect(press.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(input());
  });

  it('focuses search on reopen even when a selected member precedes it', async () => {
    await act(async () =>
      document.querySelector<HTMLElement>('[role="option"]')!.click()
    );
    await act(async () => {
      input().dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => button('manage.add_member').click());
    expect(document.activeElement).toBe(input());
    expect(options()).toEqual(['Bob']);
  });

  it('lets Enter on Add submit only the chosen member', async () => {
    await act(async () =>
      document.querySelector<HTMLElement>('[role="option"]')!.click()
    );
    const add = button('manage.add');
    await act(async () => add.focus());
    await act(async () => {
      const enter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      });
      // jsdom does not synthesize a native button click on Enter.
      if (add.dispatchEvent(enter)) add.click();
    });
    expect(http.post).toHaveBeenCalledWith(
      '/namespaces/space/groups/group/users',
      { userIds: ['alice'] }
    );
  });
});
