import { useEffect, useState } from 'react';

import { Spinner } from '@/components/ui/Spinner';
import type { Member } from '@/interface';
import { http } from '@/lib/request';

import type { ResourcePermissionsData } from '../useResourcePermissions';
import Group from './Group';
import User from './User';

interface UserFormProps {
  resource_id: string;
  namespace_id: string;
  data: ResourcePermissionsData;
  refetch: () => Promise<void>;
}

export default function Wrapper(props: UserFormProps) {
  const { resource_id, namespace_id, data, refetch } = props;
  const [members, setMembers] = useState<Member[] | null>(null);

  useEffect(() => {
    let active = true;
    if (!namespace_id) {
      setMembers([]);
      return;
    }
    setMembers(null);
    http
      .get<Member[]>(`namespaces/${namespace_id}/members`, {
        mute: true,
        timeout: 3000,
      })
      .then(result => {
        if (active) {
          setMembers(Array.isArray(result) ? result : []);
        }
      })
      .catch(() => {
        if (active) {
          setMembers([]);
        }
      });
    return () => {
      active = false;
    };
  }, [namespace_id]);

  if (members === null && data.users.length) {
    return <Spinner className="mx-auto size-5" />;
  }

  return (
    <div className="space-y-2 text-sm max-h-[60vh] sm:max-h-[60vh] overflow-y-auto overflow-x-hidden pr-3">
      <User
        data={data.users}
        members={members ?? []}
        refetch={refetch}
        resource_id={resource_id}
        namespace_id={namespace_id}
        current_permission={data.current_permission}
        current_role={data.current_role}
      />
      <Group
        data={data.groups}
        refetch={refetch}
        resource_id={resource_id}
        namespace_id={namespace_id}
        current_permission={data.current_permission}
        current_role={data.current_role}
      />
    </div>
  );
}
