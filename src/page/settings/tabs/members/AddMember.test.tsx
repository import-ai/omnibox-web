/** @jest-environment jsdom */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import type { Member } from '@/interface';
import { http } from '@/lib/request';

import AddMember from './AddMember';
import useGroupUser, { type GroupUser } from './groups/useGroupUser';
import { groupCandidates } from './memberOrder';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('@/lib/request', () => ({
  http: {
    get: jest.fn().mockResolvedValue([]),
    post: jest.fn().mockResolvedValue({}),
  },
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

function GroupPicker() {
  const group = { group_id: 'group', namespace_id: 'space' };
  const { groupUserData, groupUserRefetch, groupUsersReady } =
    useGroupUser(group);
  return groupUsersReady ? (
    <AddMember
      {...group}
      data={groupCandidates(members, groupUserData)}
      refetch={groupUserRefetch}
    />
  ) : null;
}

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
    await act(async () => root.render(<GroupPicker />));
    await act(async () => button('manage.add_member').click());
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  async function addAliceAndSelectBobDuringRefresh() {
    let finish!: (users: GroupUser[]) => void;
    (http.get as jest.Mock).mockReturnValueOnce(
      new Promise<GroupUser[]>(resolve => {
        finish = resolve;
      })
    );
    const selectFirst = () =>
      act(async () =>
        document.querySelector<HTMLElement>('[role="option"]')!.click()
      );
    await selectFirst();
    await act(async () => button('manage.add').click());
    expect(http.get).toHaveBeenCalledTimes(2);
    await act(async () => button('manage.add_member').click());
    expect(options()).toEqual(['Bob']);
    await selectFirst();
    return finish;
  }

  const users = members.map(member => ({ ...member, id: member.user_id }));

  it('keeps a valid selection when the slow refresh finishes', async () => {
    const finish = await addAliceAndSelectBobDuringRefresh();
    await act(async () => finish([users[0]]));
    await act(async () => button('manage.add').click());
    expect(http.post).toHaveBeenLastCalledWith(
      '/namespaces/space/groups/group/users',
      { userIds: ['bob'] }
    );
  });

  it('drops a selection that has already joined by the time the refresh finishes', async () => {
    const finish = await addAliceAndSelectBobDuringRefresh();
    await act(async () => finish(users));
    expect(document.querySelector('[data-slot="badge"]')).toBeNull();
    await act(async () => button('manage.add').click());
    expect(http.post).toHaveBeenCalledTimes(1);
  });

  it('ignores older refreshes after a second addition', async () => {
    const finish = await addAliceAndSelectBobDuringRefresh();
    (http.get as jest.Mock).mockResolvedValueOnce(users);
    await act(async () => button('manage.add').click());
    await act(async () => finish([users[0]]));
    await act(async () => button('manage.add_member').click());
    expect(options()).toEqual([]);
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
