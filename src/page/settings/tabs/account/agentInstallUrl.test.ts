import { agentInstallUrl } from './agentInstallUrl';

it.each([
  ['https://test.omnibox.pro', 'https://test-api.omnibox.pro'],
  ['https://pre.omnibox.pro', 'https://pre-api.omnibox.pro'],
  ['https://www.omnibox.pro', 'https://api.omnibox.pro'],
  ['https://omnibox.pro', 'https://api.omnibox.pro'],
  ['https://box.example:8443', 'https://box.example:8443/open/api'],
])('copies the installation guide for %s', (origin, base) => {
  expect(agentInstallUrl(origin)).toBe(`${base}/v1/install.md`);
});
