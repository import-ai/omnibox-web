const cloudApiBases = new Map([
  ['https://test.omnibox.pro', 'https://test-api.omnibox.pro'],
  ['https://pre.omnibox.pro', 'https://pre-api.omnibox.pro'],
  ['https://www.omnibox.pro', 'https://api.omnibox.pro'],
  ['https://omnibox.pro', 'https://api.omnibox.pro'],
]);

export function agentInstallUrl(origin: string) {
  const base = cloudApiBases.get(origin) ?? `${origin}/open/api`;
  return `${base}/v1/install.md`;
}
