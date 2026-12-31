/** @jest-environment jsdom */
import { triggerGlobalFileUpload } from './utils';
jest.mock('@/const', () => ({ ALLOW_FILE_EXTENSIONS: '.txt' }));
jest.mock('@/lib/openFilePicker', () => ({ openFilePicker: jest.fn() }));
jest.mock('./store', () => ({
  useSidebarStore: {
    getState: () => ({ setCurrentUploadTargetId: jest.fn() }),
  },
}));

test('a cancelled or superseded picker never attributes normal uploads to a guide', () => {
  const input = document.createElement('input');
  input.id = 'global-sidebar-file-input';
  input.type = 'file';
  document.body.appendChild(input);
  try {
    triggerGlobalFileUpload('private', 'guide-1');
    expect(input.dataset.uploadGuideId).toBe('guide-1');
    input.dispatchEvent(new Event('cancel'));
    expect(input.dataset.uploadGuideId).toBeUndefined();
    triggerGlobalFileUpload('private', 'guide-2');
    triggerGlobalFileUpload('folder');
    expect(input.dataset.uploadGuideId).toBeUndefined();
  } finally {
    input.remove();
  }
});
