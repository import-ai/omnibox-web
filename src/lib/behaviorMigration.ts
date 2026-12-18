export type ActionIdentity = {
  action_id: string;
  action_started_at: string;
};

let percent = 0;
let clientVersion = 'unknown';
let clientBuild = 'unknown';
const anonymousBucket = Math.floor(Math.random() * 100);

export function configureBehaviorMigration(
  rollout: number,
  version: string,
  build: string
) {
  percent =
    Number.isInteger(rollout) && rollout >= 0 && rollout <= 100 ? rollout : 0;
  clientVersion = version;
  clientBuild = build;
}

export function behaviorUser() {
  try {
    return localStorage.getItem('uid') || '';
  } catch {
    return '';
  }
}

export function inMigrationGroup() {
  if (
    !percent ||
    typeof window === 'undefined' ||
    'ReactNativeWebView' in window
  )
    return false;
  // Stable FNV-1a buckets across clients. Anonymous traffic is bucketed per page.
  const seed = behaviorUser();
  if (!seed) return anonymousBucket < percent;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++)
    hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  return (hash >>> 0) % 100 < percent;
}

export function migrationFields() {
  return {
    origin_platform: 'web',
    client_version: clientVersion,
    client_build: clientBuild,
    contract_version: 1,
    migration_group: inMigrationGroup() ? 'shadow' : 'control',
  };
}
