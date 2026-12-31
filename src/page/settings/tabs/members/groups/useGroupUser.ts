import axios from 'axios';
import { useEffect, useRef, useState } from 'react';

import { Member, Role } from '@/interface';
import { http } from '@/lib/request';

import { orderMembers } from '../memberOrder';

export interface GroupUser {
  role: Role;
  id: string;
  email: string | null;
  username: string;
  joined_at?: string;
}

export interface UseGroupUser {
  namespace_id: string;
  group_id: string;
}

export default function useGroupUser(props: UseGroupUser) {
  const { group_id, namespace_id } = props;
  const [groupUserData, onData] = useState<GroupUser[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const latestRequest = useRef(0);
  const groupUserRefetch = (added: Member[] = []) => {
    const request = ++latestRequest.current;
    // Exclude confirmed additions from the picker before the refresh completes.
    if (added.length) {
      onData(current => {
        const ids = new Set(current?.map(user => user.id));
        const users = added
          .filter(member => !ids.has(member.user_id))
          .map(({ user_id, username, email, role }) => ({
            id: user_id,
            username,
            email,
            role,
          }));
        return [...(current ?? []), ...users];
      });
    }
    setLoadError(false);
    const source = axios.CancelToken.source();
    http
      .get<GroupUser[]>(
        `/namespaces/${namespace_id}/groups/${group_id}/users`,
        {
          cancelToken: source.token,
        }
      )
      .then((users: GroupUser[]) => {
        if (request === latestRequest.current) {
          onData(orderMembers(users, localStorage.getItem('uid')));
        }
      })
      .catch(error => {
        if (request === latestRequest.current && !axios.isCancel(error))
          setLoadError(true);
      });
    return () => {
      source.cancel();
    };
  };
  const onRemove = (userId: string) => {
    http
      .delete(`/namespaces/${namespace_id}/groups/${group_id}/users/${userId}`)
      .then(() => groupUserRefetch());
  };

  useEffect(groupUserRefetch, []);

  return {
    loadError,
    onRemove,
    groupUserData: groupUserData ?? [],
    groupUsersReady: groupUserData !== null,
    groupUserRefetch,
  };
}
