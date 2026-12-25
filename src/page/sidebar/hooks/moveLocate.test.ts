import { getSmartFolderChildSidebarKey } from '../components/smart-folder';
import { locateSidebarResource } from '../utils';
import { syncMoveResult, syncSingleMoveResult } from './batchMoveSync';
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
      nodes: {
        doc: { id: 'doc', parentId: mockParentId },
        folder: { id: 'folder', parentId: null },
        sibling: { id: 'sibling', parentId: 'folder' },
      },
      applyManualDrop: mockApplyDrop,
    }),
  },
}));
jest.mock('../utils', () => ({ locateSidebarResource: jest.fn() }));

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

it('follows a manual drop across folders, ignoring sibling reorders', async () => {
  mockParentId = 'old';
  mockApplyDrop.mockImplementationOnce(() => {
    mockParentId = 'folder';
  });
  await applyManualDropAndLocate(drop);
  expect(locateSidebarResource).toHaveBeenCalledWith('doc');
  await applyManualDropAndLocate({
    ...drop,
    position: 'after',
    targetId: 'sibling',
  });
  expect(locateSidebarResource).toHaveBeenCalledTimes(1);
});

it('does not jump after a failed drop or a selection change', async () => {
  mockParentId = 'old';
  mockApplyDrop.mockRejectedValueOnce(new Error('failed'));
  await expect(applyManualDropAndLocate(drop)).rejects.toThrow('failed');
  mockApplyDrop.mockImplementationOnce(() => {
    mockParentId = 'folder';
    mockActiveId = 'other';
  });
  await applyManualDropAndLocate(drop);
  expect(locateSidebarResource).not.toHaveBeenCalled();
});
