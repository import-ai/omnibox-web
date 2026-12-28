import { useCopilotStore } from '@/page/copilot/copilotStore';

import { getSmartFolderChildSidebarKey } from '../components/smart-folder';
import {
  getMoveResourceId,
  syncMoveResult,
  syncSingleMoveResult,
} from './batchMoveSync';
import { applyManualDropAndLocate } from './manualDropSync';

const app = { fire: jest.fn() };
const mockApplyDrop = jest.fn();
let mockActiveId: string;
let mockParentId: string;

jest.mock('../store', () => ({
  useSidebarStore: {
    getState: () => ({
      namespaceId: 'ns',
      activeId: mockActiveId,
      activate: (id: string) => {
        mockActiveId = id;
      },
      nodes: {
        doc: { id: 'doc', parentId: mockParentId },
        folder: { id: 'folder', parentId: null },
        sibling: { id: 'sibling', parentId: 'folder' },
      },
      applyManualDrop: mockApplyDrop,
    }),
  },
}));

const move = {
  app,
  currentResourceId: 'doc',
  movedId: 'doc',
  previousParentId: 'old',
  targetId: 'folder',
};
const drop = { dragId: 'doc', position: 'inside', targetId: 'folder' } as const;

beforeEach(() => {
  jest.clearAllMocks();
  useCopilotStore.getState().clearAll();
  mockActiveId = 'doc';
  mockParentId = 'folder';
});

it.each(['doc', getSmartFolderChildSidebarKey('smart', 'doc')])(
  'locates the source once after moving the active row %s',
  activeId => {
    mockActiveId = activeId;
    syncSingleMoveResult(move);
    expect(
      app.fire.mock.calls.filter(([event]) => event === 'scroll_to_resource')
    ).toEqual([['scroll_to_resource', 'doc']]);
  }
);

it('follows the visible preview for both batch moves and normal drops', () => {
  const route = '/ns/chat/conversation';
  expect(getMoveResourceId(route, 'ns')).toBeUndefined();
  useCopilotStore.getState().previewResource('ns', 'doc');
  expect(getMoveResourceId('/other/chat', 'other')).toBeUndefined();
  const currentResourceId = getMoveResourceId(route, 'ns');
  syncMoveResult({
    app,
    currentResourceId,
    movedIds: ['doc', 'sibling'],
    previousParentIds: { doc: 'old', sibling: 'old' },
    targetId: 'folder',
  });
  expect(app.fire).toHaveBeenCalledWith('scroll_to_resource', 'doc');
  app.fire.mockClear();
  syncSingleMoveResult({ ...move, currentResourceId });
  expect(app.fire).toHaveBeenCalledWith('scroll_to_resource', 'doc');
  useCopilotStore.getState().closePreview('ns');
  expect(getMoveResourceId('/ns/other', 'ns')).toBe('other');
});

it('leaves menu navigation and newer selections alone', () => {
  syncSingleMoveResult({ ...move, skipLocate: true });
  syncSingleMoveResult({ ...move, previousParentId: 'folder' });
  mockActiveId = 'other';
  syncSingleMoveResult(move);
  expect(app.fire).not.toHaveBeenCalledWith('scroll_to_resource', 'doc');
});

it('ignores an active resource missing from the successful batch', () => {
  syncMoveResult({
    app,
    currentResourceId: 'doc',
    movedIds: ['sibling'],
    previousParentIds: { sibling: 'old' },
    targetId: 'folder',
  });
  expect(app.fire).not.toHaveBeenCalledWith('scroll_to_resource', 'doc');
});

it.each(['doc', getSmartFolderChildSidebarKey('smart', 'doc')])(
  'follows a manual drop of %s across folders, ignoring sibling reorders',
  async activeId => {
    mockActiveId = activeId;
    mockParentId = 'old';
    mockApplyDrop.mockImplementationOnce(() => {
      mockParentId = 'folder';
    });
    await applyManualDropAndLocate(drop, app);
    expect(app.fire).toHaveBeenCalledWith('scroll_to_resource', 'doc');
    expect(mockActiveId).toBe('doc');
    await applyManualDropAndLocate(
      {
        ...drop,
        position: 'after',
        targetId: 'sibling',
      },
      app
    );
    expect(
      app.fire.mock.calls.filter(([event]) => event === 'scroll_to_resource')
    ).toEqual([['scroll_to_resource', 'doc']]);
    const updates = app.fire.mock.calls.filter(
      ([name]) => name === 'update_resource'
    );
    expect(updates).toEqual([
      [
        'update_resource',
        expect.objectContaining({
          id: 'doc',
          parent_id: 'folder',
          path: [
            expect.objectContaining({ id: 'folder' }),
            expect.objectContaining({ id: 'doc' }),
          ],
        }),
        { sidebarSynced: true },
      ],
    ]);
    // The detail menu uses the last parent received by update_resource.
    app.fire.mockClear();
    mockParentId = 'old';
    syncSingleMoveResult({
      ...move,
      previousParentId: updates[0][1].parent_id,
      targetId: 'old',
    });
    expect(
      app.fire.mock.calls.filter(([name]) => name === 'scroll_to_resource')
    ).toEqual([['scroll_to_resource', 'doc']]);
  }
);

it('does not jump after a failed drop or a selection change', async () => {
  mockParentId = 'old';
  mockApplyDrop.mockRejectedValueOnce(new Error('failed'));
  await expect(applyManualDropAndLocate(drop, app)).rejects.toThrow('failed');
  mockApplyDrop.mockImplementationOnce(() => {
    mockParentId = 'folder';
    mockActiveId = 'other';
  });
  await applyManualDropAndLocate(drop, app);
  expect(app.fire).not.toHaveBeenCalled();
});
