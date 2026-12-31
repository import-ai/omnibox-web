import type { IResourceData } from '@/interface';
import { fetchChildren, uploadResource } from '@/service/resource';

import type { SidebarStore } from '../types';
import { buildUploadActions } from './upload';

jest.mock('@/service/resource', () => ({
  fetchChildren: jest.fn(),
  uploadResource: jest.fn(),
}));

const resource = {
  id: 'file',
  name: 'sample.txt',
  resource_type: 'file',
  space_type: 'private',
  parent_id: 'root',
} as IResourceData;
const files = {} as FileList;

function setup(sort = 'manual') {
  const state = {
    namespaceId: 'ns',
    nodes: { root: { id: 'root', spaceType: 'private', children: ['old'] } },
    ui: {},
    dialogs: { upload: {} },
    resourceSorts: { private: { sort_by: sort } },
    toggleSpace: jest.fn(),
    refreshChildren: jest.fn(),
  } as unknown as SidebarStore;
  const { uploadFiles } = buildUploadActions(
    fn => fn(state),
    () => state
  );
  return { state, uploadFiles };
}

test('reveals each guided file immediately even when the next upload fails', async () => {
  const { state, uploadFiles } = setup();
  jest.mocked(uploadResource).mockImplementationOnce(async (_, options) => {
    expect(options.guideId).toBe('guide');
    options.onUploaded?.(resource);
    expect(state.nodes.root.children).toEqual(['old', 'file']);
    expect(state.nodes.file.parentId).toBe('root');
    expect(state.toggleSpace).toHaveBeenCalledWith('private', true);
    throw new Error('quota');
  });
  await expect(uploadFiles('root', files, 'guide')).rejects.toThrow('quota');
  expect(state.nodes.root.children).toEqual(['old', 'file']);
  expect(state.dialogs.upload).toEqual({});
});

test('ordinary uploads retain their result and insertion if sort refresh fails', async () => {
  const { state, uploadFiles } = setup('updated_at');
  jest.mocked(fetchChildren).mockRejectedValueOnce(new Error('offline'));
  jest.mocked(uploadResource).mockImplementationOnce(async (_, options) => {
    expect(options.guideId).toBeUndefined();
    options.onUploaded?.(resource);
    return [resource];
  });
  await expect(uploadFiles('root', files)).resolves.toBe('file');
  expect(state.nodes.root.children).toEqual(['file', 'old']);
  expect(state.toggleSpace).not.toHaveBeenCalled();
});

test('does not insert a late response into another namespace', async () => {
  const { state, uploadFiles } = setup();
  jest.mocked(uploadResource).mockImplementationOnce(async (_, options) => {
    state.namespaceId = 'other';
    options.onUploaded?.(resource);
    return [resource];
  });
  await uploadFiles('root', files, 'guide');
  expect(state.nodes.root.children).toEqual(['old']);
  expect(state.nodes.file).toBeUndefined();
  expect(state.toggleSpace).not.toHaveBeenCalled();
});
