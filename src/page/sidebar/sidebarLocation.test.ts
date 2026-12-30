import {
  beginSidebarLocation,
  cancelSidebarLocation,
  captureSidebarLocation,
} from './sidebarLocation';
import { useSidebarStore } from './store';
import { locateSidebarResource } from './utils';
jest.mock('@/const', () => ({ ALLOW_FILE_EXTENSIONS: '' }));
jest.mock('@/lib/openFilePicker', () => ({}));

jest.mock('./store', () => ({
  useSidebarStore: { getState: jest.fn() },
}));
jest.mock('./sidebarScroll', () => ({
  scrollSidebarResourceIntoView: jest.fn(),
}));

function setup() {
  const state = {
    namespaceId: 'ns',
    activeId: 'a',
    nodes: { a: { spaceType: 'private' }, b: { spaceType: 'private' } },
    activate: jest.fn(),
    toggleSpace: jest.fn(),
    expandPathTo: jest.fn().mockResolvedValue(undefined),
  };
  (useSidebarStore.getState as jest.Mock).mockReturnValue(state);
  return state;
}

it('does not activate or open a space for a missing resource', async () => {
  const state = setup();
  await locateSidebarResource('removed');
  expect(state.activate).not.toHaveBeenCalled();
  expect(state.toggleSpace).not.toHaveBeenCalled();
});

it('does not let a slow locate override a later request for the original selection', async () => {
  const state = setup();
  let complete!: () => void;
  state.expandPathTo.mockReturnValueOnce(
    new Promise<void>(resolve => {
      complete = resolve;
    })
  );
  const first = locateSidebarResource('b');
  await locateSidebarResource('a');
  complete();
  await first;
  expect(state.activate.mock.calls).toEqual([['a']]);
});

it('does not select a resource whose access was revoked during expansion', async () => {
  const state = setup();
  const pending = locateSidebarResource('b');
  Object.assign(state.nodes.b, { currentPermission: 'no_access' });
  await pending;
  expect(state.toggleSpace).not.toHaveBeenCalled();
  expect(state.activate).not.toHaveBeenCalled();
});

it('does not restore an old selection after switching away and back to the same namespace', async () => {
  const state = setup();
  const pending = locateSidebarResource('b');
  Object.assign(state, { rootIds: { private: 'new-root', teamspace: '' } });
  await pending;
  expect(state.activate).not.toHaveBeenCalled();
});

it('invalidates pending follow-ups on a sidebar click, not on a queued automatic reveal', async () => {
  const state = setup();
  const pending = locateSidebarResource('b');
  const isCurrent = captureSidebarLocation();
  cancelSidebarLocation();
  await pending;
  expect(state.activate).not.toHaveBeenCalled();
  expect(isCurrent()).toBe(false);
  const queued = captureSidebarLocation();
  const first = beginSidebarLocation(true);
  beginSidebarLocation(true);
  expect(first.signal.aborted).toBe(true);
  expect(queued()).toBe(true);
});

it('does not follow an unrelated smart folder or a new selection after a move', () => {
  const state = setup();
  const follow = captureSidebarLocation('a');
  expect(captureSidebarLocation('b')()).toBe(false);
  expect(follow()).toBe(true);
  state.activeId = 'b';
  expect(follow()).toBe(false);
});
