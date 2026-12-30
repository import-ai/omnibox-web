/** @jest-environment jsdom */

import { fetchChildren, updateManualSort } from '@/service/resource';

import { type TreeNode, useSidebarStore } from '../store';
import { initialState } from '../store/types';
import { applyManualDropAndLocate } from './manualDropSync';

jest.mock('@/service/resource', () => ({
  fetchChildren: jest.fn(),
  updateManualSort: jest.fn(),
}));

const app = { fire: jest.fn() };
const get = useSidebarStore.getState;
const writes = jest.mocked(updateManualSort);

function node(
  id: string,
  parentId: string | null,
  children?: string[]
): TreeNode {
  return {
    id,
    parentId,
    name: id,
    resourceType: children ? 'folder' : 'doc',
    children: children ?? [],
    hasChildren: !!children?.length,
    spaceType: 'private',
    createdAt: '',
    updatedAt: '',
    manualSortInitializedAt: null,
    readOnly: false,
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  writes.mockResolvedValue(undefined);
  useSidebarStore.setState({
    ...initialState,
    namespaceId: 'ns',
    rootIds: { private: 'root', teamspace: '' },
    resourceSorts: {
      ...initialState.resourceSorts,
      private: { sort_by: 'manual', sort_order: 'asc' },
    },
    nodes: {
      root: node('root', null, ['a', 'b']),
      a: node('a', 'root', ['doc', 'anchor']),
      b: node('b', 'root', ['other']),
      doc: node('doc', 'a'),
      anchor: node('anchor', 'a'),
      other: node('other', 'b'),
    },
    ui: { b: { loaded: true, loading: false, expanded: false } },
    activeId: 'doc',
  });
});

function moveToB(dragId: string) {
  return applyManualDropAndLocate(
    { dragId, targetId: 'b', position: 'inside' },
    app
  );
}

function followAnchor() {
  return applyManualDropAndLocate(
    { dragId: 'doc', targetId: 'anchor', position: 'before' },
    app
  );
}

it("locates the selected document using the queued anchor's new parent", async () => {
  await Promise.all([moveToB('anchor'), followAnchor()]);
  expect(get().nodes.b.children).toEqual(['other', 'doc', 'anchor']);
  expect(app.fire).toHaveBeenCalledWith('scroll_to_resource', 'doc');
  expect(app.fire).toHaveBeenCalledWith(
    'update_resource',
    expect.objectContaining({ id: 'doc', parent_id: 'b' }),
    { sidebarSynced: true }
  );
});

it('uses the last committed source parent when the same item moves twice', async () => {
  await Promise.all([moveToB('doc'), followAnchor()]);
  expect(get().nodes.doc.parentId).toBe('a');
  expect(
    app.fire.mock.calls.filter(([event]) => event === 'scroll_to_resource')
  ).toEqual([
    ['scroll_to_resource', 'doc'],
    ['scroll_to_resource', 'doc'],
  ]);
});

it.each(['sort', 'roots', 'namespace'])(
  'discards in-flight and queued drops after a %s change',
  async change => {
    const first = moveToB('anchor');
    const second = followAnchor();
    if (change === 'sort') {
      get().setResourceSort('private', { sort_by: 'title', sort_order: 'asc' });
    } else if (change === 'roots') {
      useSidebarStore.setState({ rootIds: { ...get().rootIds } });
    } else {
      useSidebarStore.setState({ namespaceId: 'next' });
    }
    await Promise.all([first, second]);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(get().nodes.b.children).toEqual(['other']);
    expect(app.fire).not.toHaveBeenCalled();
  }
);

it('does not use a new sort order after awaiting a child read', async () => {
  useSidebarStore.setState({ ui: {} });
  jest.mocked(fetchChildren).mockResolvedValueOnce([]);
  const pending = moveToB('doc');
  get().setResourceSort('private', { sort_by: 'title', sort_order: 'asc' });
  await pending;
  expect(fetchChildren).toHaveBeenCalledTimes(1);
  expect(writes).not.toHaveBeenCalled();
  expect(app.fire).not.toHaveBeenCalled();
});

it('commits a confirmed move without locating after a newer selection', async () => {
  await applyManualDropAndLocate(
    { dragId: 'doc', targetId: 'b', position: 'inside' },
    app,
    undefined,
    () => false
  );
  expect(get().nodes.doc.parentId).toBe('b');
  expect(app.fire).not.toHaveBeenCalled();
});

it('continues from the unchanged tree when the first drop fails', async () => {
  writes.mockRejectedValueOnce(new Error('failed'));
  const first = moveToB('anchor');
  const second = followAnchor();
  await expect(first).rejects.toThrow('failed');
  await second;
  expect(writes).toHaveBeenCalledTimes(2);
  expect(get().nodes.a.children).toEqual(['doc', 'anchor']);
  expect(app.fire).not.toHaveBeenCalled();
});
