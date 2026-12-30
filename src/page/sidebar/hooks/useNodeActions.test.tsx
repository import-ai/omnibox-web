/** @jest-environment jsdom */

import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { addToChatContext, openCopilotForChatContext } from '@/lib/chatBridge';
import { navigateToResource } from '@/page/resource/resourceNavigation';
import {
  getSmartFolderSourceResourceId,
  isSmartFolderChildResource,
} from '@/page/sidebar/components/smart-folder';
import type { TreeNode } from '@/page/sidebar/store/types';
import { locateSidebarResource } from '@/page/sidebar/utils';

import { useNodeActions, UseNodeActionsReturn } from './useNodeActions';

const navigate = jest.fn();
const fire = jest.fn();
const create = jest.fn();
const move = jest.fn();
const rename = jest.fn();
const patch = jest.fn();
const openCreateFolderDialog = jest.fn();
const openCreateLinkDialog = jest.fn();
const showPaywall = jest.fn();
let node: TreeNode;

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/namespace/folder' }),
  useNavigate: () => navigate,
}));

jest.mock('@/components/ui/Sidebar', () => ({
  useSidebar: () => ({ setOpenMobile: jest.fn() }),
}));

jest.mock('@/hooks/useApp', () => ({
  __esModule: true,
  default: () => ({ fire }),
}));

jest.mock('@/hooks/useMobile', () => ({
  useIsMobile: () => false,
}));

jest.mock('@/lib/chatBridge', () => ({
  addToChatContext: jest.fn(),
  openCopilotForChatContext: jest.fn(),
}));

jest.mock('@/lib/deleteResource', () => ({
  deleteResource: jest.fn(),
}));

jest.mock('@/components/paywall/paywallContext', () => ({
  usePaywall: () => ({ request: null, showPaywall, hidePaywall: jest.fn() }),
}));

jest.mock('@/lib/request', () => ({
  http: { get: jest.fn() },
}));

jest.mock('@/page/sidebar/components/smart-folder', () => ({
  getSmartFolderParentIdFromChildKey: () => undefined,
  getSmartFolderSourceParentId: () => undefined,
  getSmartFolderSourceResourceId: jest.fn(),
  isSmartFolderChildResource: jest.fn(),
}));

jest.mock('@/page/sidebar/store', () => ({
  useNode: () => node,
  useSidebarStore: {
    getState: () => ({
      create,
      move,
      activeId: 'folder',
      nodes: { [node.id]: node },
      openCreateFolderDialog,
      openCreateLinkDialog,
      patch,
      rename,
    }),
  },
}));

jest.mock('@/page/resource/resourceNavigation', () => ({
  ...jest.requireActual('@/page/resource/resourceNavigation'),
  navigateToResource: jest.fn(),
}));

jest.mock('@/page/sidebar/utils', () => ({
  locateSidebarResource: jest.fn(),
  triggerGlobalFileUpload: jest.fn(),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const folder: TreeNode = {
  id: 'folder',
  parentId: 'private',
  spaceType: 'private',
  name: 'Folder',
  resourceType: 'folder',
  hasChildren: false,
  createdAt: '',
  updatedAt: '',
  children: [],
};

describe('useNodeActions', () => {
  let container: HTMLDivElement;
  let root: Root;
  let current: UseNodeActionsReturn;

  function Probe() {
    current = useNodeActions(node.id, 'namespace');
    return null;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    node = { ...folder };
    jest
      .mocked(getSmartFolderSourceResourceId)
      .mockImplementation((resource: { id: string }) => resource.id);
    jest.mocked(isSmartFolderChildResource).mockReturnValue(false);
    jest.mocked(locateSidebarResource).mockResolvedValue(undefined);
    create.mockResolvedValue('created');
    move.mockResolvedValue(undefined);
    rename.mockResolvedValue(undefined);
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it.each([
    ['handleAddToChat', 'resource'],
    ['handleAddAllToChat', 'folder'],
  ] as const)(
    'opens Copilot through the app bridge for %s',
    async (action, type) => {
      await act(async () => root.render(<Probe />));

      act(() => current[action]());

      expect(openCopilotForChatContext).toHaveBeenCalledWith('namespace', {
        fire,
      });
      expect(addToChatContext).toHaveBeenCalledWith(node, type);
      expect(
        jest.mocked(addToChatContext).mock.invocationCallOrder[0]
      ).toBeLessThan(
        jest.mocked(openCopilotForChatContext).mock.invocationCallOrder[0]
      );
      expect(navigate).not.toHaveBeenCalled();
    }
  );

  it('opens the folder dialog and renames without navigating', async () => {
    await act(async () => root.render(<Probe />));
    await act(async () => current.handleEdit());

    expect(current.folderEditOpen).toBe(true);
    expect(navigate).not.toHaveBeenCalled();

    await act(async () => current.handleRenameFolder('Renamed'));

    expect(rename).toHaveBeenCalledWith('folder', 'Renamed');
    expect(fire).toHaveBeenCalledWith('update_resource', {
      id: 'folder',
      name: 'Renamed',
    });
  });

  it('opens the dialog and renames the source for smart folder child folders', async () => {
    node = {
      ...folder,
      id: 'smart-folder-child-smart-folder-source-folder',
      parentId: 'smart-folder',
    };
    jest
      .mocked(getSmartFolderSourceResourceId)
      .mockReturnValue('source-folder');
    jest.mocked(isSmartFolderChildResource).mockReturnValue(true);

    await act(async () => root.render(<Probe />));
    await act(async () => current.handleEdit());

    expect(current.folderEditOpen).toBe(true);
    expect(navigate).not.toHaveBeenCalled();

    await act(async () => current.handleRenameFolder('Renamed'));

    expect(rename).toHaveBeenCalledWith('source-folder', 'Renamed');
    expect(patch).toHaveBeenCalledWith(node.id, { name: 'Renamed' });
    expect(fire).toHaveBeenNthCalledWith(
      1,
      'refresh_smart_folder_children',
      'smart-folder'
    );
    expect(fire).toHaveBeenNthCalledWith(2, 'update_resource', {
      id: 'source-folder',
      name: 'Renamed',
    });
  });

  it('locates resources created or moved from node actions', async () => {
    await act(async () => root.render(<Probe />));

    current.handleCreateFile();
    await act(async () => Promise.resolve());
    expect(navigateToResource).toHaveBeenCalledWith(
      navigate,
      '/namespace/created/edit',
      { state: { fromSidebar: true, focusTitle: true } }
    );
    expect(locateSidebarResource).toHaveBeenLastCalledWith('created');

    current.handleCreateFolderWithDialog();
    expect(openCreateFolderDialog).toHaveBeenCalledWith('folder');
    expect(locateSidebarResource).toHaveBeenCalledTimes(1);

    current.handleCreateLinkWithDialog();
    expect(openCreateLinkDialog).toHaveBeenCalledWith('folder');

    jest.mocked(navigateToResource).mockClear();
    move.mockImplementationOnce(async () => {
      node = { ...node, parentId: 'target' };
    });
    await act(async () => current.handleMoveFinished(['folder'], 'target'));
    expect(fire).toHaveBeenCalledWith(
      'scroll_to_resource',
      'folder',
      undefined,
      'instant'
    );
    expect(locateSidebarResource).toHaveBeenCalledTimes(1);
    expect(navigateToResource).not.toHaveBeenCalled();
  });

  it('leaves another open resource in place after moving a sibling', async () => {
    await act(async () => root.render(<Probe />));

    await act(async () => current.handleMoveFinished(['other'], 'target'));

    expect(navigateToResource).not.toHaveBeenCalled();
    expect(locateSidebarResource).not.toHaveBeenCalled();
  });

  it('does not move or locate a resource when it targets itself', async () => {
    await act(async () => root.render(<Probe />));

    await act(async () => current.handleMoveFinished(['folder'], 'folder'));

    expect(move).not.toHaveBeenCalled();
    expect(locateSidebarResource).not.toHaveBeenCalled();
    expect(fire).not.toHaveBeenCalled();
  });

  it('opens the storage paywall when file creation hits the quota', async () => {
    create.mockRejectedValue({
      response: { data: { code: 'storage_quota_exceeded' } },
    });
    await act(async () => root.render(<Probe />));

    await act(async () => current.handleCreateFile());
    await act(async () => undefined);

    expect(create).toHaveBeenCalledWith('folder', 'doc', undefined, {
      muteCodes: ['storage_quota_exceeded'],
    });
    expect(showPaywall).toHaveBeenCalledWith('storage_limit', {
      namespaceId: 'namespace',
      tier: undefined,
      isOwner: undefined,
      trigger: 'sidebar_file_create',
    });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('leaves other file creation errors to the global error handler', async () => {
    create.mockRejectedValue({
      response: { data: { code: 'forbidden' } },
    });
    await act(async () => root.render(<Probe />));

    await act(async () => current.handleCreateFile());
    await act(async () => undefined);

    expect(showPaywall).not.toHaveBeenCalled();
  });
});
