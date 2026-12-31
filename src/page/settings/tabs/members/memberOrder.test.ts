import type { Member, Permission, Role, UserPermission } from '@/interface';

import { groupCandidates, orderMembers, orderPermissions } from './memberOrder';

function member(id: string, role: Role, joined_at?: string): Member {
  return {
    id: 'row-' + id,
    user_id: id,
    username: id,
    email: null,
    role,
    joined_at,
    permission: 'can_view',
  };
}

const early = '2026-01-01T00:00:00Z';
const late = '2026-02-01T00:00:00Z';

it('pins the viewer and sorts peers by role, time and user ID across refreshes', () => {
  const rows = [
    member('b', 'member', early),
    member('z', 'admin', late),
    member('a', 'member', early),
    member('me', 'member', late),
    member('owner', 'owner', late),
    member('y', 'admin', early),
  ];
  const ids = () => orderMembers(rows, 'me').map(row => row.user_id);
  expect(ids()).toEqual(['me', 'owner', 'y', 'z', 'a', 'b']);
  expect(rows[0].user_id).toBe('b');
  rows[0].nickname = 'AAA';
  rows.reverse();
  expect(ids()).toEqual(['me', 'owner', 'y', 'z', 'a', 'b']);
  rows[0].role = 'member';
  expect(ids()).toEqual(['me', 'owner', 'z', 'a', 'b', 'y']);
});

it('uses group join time and does not insert a missing viewer', () => {
  const rows = [
    { id: 'a', role: 'member', joined_at: late },
    { id: 'z', role: 'member', joined_at: early },
    { id: 'b', role: 'admin' },
  ] as const;
  expect(orderMembers([...rows], 'other').map(row => row.id)).toEqual([
    'b',
    'z',
    'a',
  ]);
  expect(orderMembers([...rows], 'a').map(row => row.id)).toEqual([
    'a',
    'b',
    'z',
  ]);
});

it('ranks by resource permission and space join time, falling back to ID for missing profiles', () => {
  const row = (id: string, permission: Permission): UserPermission => ({
    id: 1,
    permission,
    user: { id, username: id, email: '' },
  });
  const users = [
    row('b', 'can_view'),
    row('me', 'can_view'),
    row('a', 'can_view'),
    row('c', 'can_comment'),
    row('d', 'can_edit'),
    row('z', 'can_edit'),
    row('f', 'full_access'),
    row('x', 'no_access'),
  ];
  const profiles = new Map([
    ['d', member('d', 'owner', late)],
    ['z', member('z', 'member', early)],
  ]);
  expect(orderPermissions(users, 'me', profiles).map(r => r.user?.id)).toEqual([
    'me',
    'f',
    'z',
    'd',
    'c',
    'a',
    'b',
    'x',
  ]);
  expect(orderPermissions(users, null, new Map()).map(r => r.user?.id)).toEqual(
    ['f', 'd', 'z', 'c', 'a', 'b', 'me', 'x']
  );
});

it('excludes group members by ID even with null emails, retaining space order', () => {
  const space = orderMembers(
    [
      member('a', 'member', late),
      member('b', 'owner', early),
      member('me', 'member', late),
      member('z', 'member', early),
    ],
    'me'
  );
  expect(groupCandidates(space, [{ id: 'b' }]).map(row => row.user_id)).toEqual(
    ['me', 'z', 'a']
  );
});
