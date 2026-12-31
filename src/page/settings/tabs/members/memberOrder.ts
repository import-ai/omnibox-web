import type { Member, Permission, Role, UserPermission } from '@/interface';

export const ROLE_LEVEL: Record<Role, number> = {
  owner: 0,
  admin: 1,
  member: 2,
};

const PERMISSION_LEVEL: Record<Permission, number> = {
  full_access: 0,
  can_edit: 1,
  can_comment: 2,
  can_view: 3,
  no_access: 4,
};

interface OrderKey {
  id: string;
  level: number;
  joinedAt?: string;
}

function ordered<T>(
  items: T[],
  uid: string | null,
  key: (item: T) => OrderKey
) {
  return items
    .map(item => {
      const { id, level, joinedAt } = key(item);
      const time = Date.parse(joinedAt ?? '');
      return {
        item,
        id,
        level: id === uid ? -1 : level,
        time: Number.isFinite(time) ? time : Infinity,
      };
    })
    .sort(
      (a, b) =>
        a.level - b.level ||
        a.time - b.time ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    )
    .map(({ item }) => item);
}

export function orderMembers<
  T extends { role: Role; joined_at?: string } & (
    { user_id: string } | { id: string }
  ),
>(members: T[], uid: string | null) {
  return ordered(members, uid, member => ({
    id: 'user_id' in member ? member.user_id : member.id,
    level: ROLE_LEVEL[member.role],
    joinedAt: member.joined_at,
  }));
}

export function orderPermissions(
  users: UserPermission[],
  uid: string | null,
  profiles: Map<string, Member>
) {
  return ordered(users, uid, row => ({
    id: row.user?.id ?? '',
    level: PERMISSION_LEVEL[row.permission],
    joinedAt: row.user && profiles.get(row.user.id)?.joined_at,
  }));
}

export function groupCandidates(members: Member[], users: { id: string }[]) {
  const groupIds = new Set(users.map(user => user.id));
  return members.filter(member => !groupIds.has(member.user_id));
}
