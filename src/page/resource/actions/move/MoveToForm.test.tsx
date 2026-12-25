/** @jest-environment jsdom */

import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { fetchChildren, searchResources } from '@/service/resource';

import MoveToForm from './MoveToForm';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock('@/components/resourcePicker', () =>
  jest.requireActual('@/components/resourcePicker/ResourcePicker')
);

const mockTranslate = (key: string) => key;

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: mockTranslate }),
}));

jest.mock('@/page/sidebar/store', () => {
  const state = {
    resourceSorts: { private: undefined, teamspace: undefined },
  };
  return {
    useSidebarStore: (selector: (value: typeof state) => unknown) =>
      selector(state),
  };
});

jest.mock('@/service/resource', () => ({
  fetchChildren: jest.fn(),
  fetchSmartFolderChildren: jest.fn(),
  searchResources: jest.fn(),
}));

const fetchSortedWorkspaceRootResources = jest.fn();

jest.mock('@/components/resourcePicker/workspaceResourcePickerSort', () => ({
  ...jest.requireActual(
    '@/components/resourcePicker/workspaceResourcePickerSort'
  ),
  fetchSortedWorkspaceRootResources: (...args: unknown[]) =>
    fetchSortedWorkspaceRootResources(...args),
}));

describe('MoveToForm', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    jest.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('tracks root loading until an empty response succeeds', async () => {
    let resolveRoots!: (value: object) => void;
    fetchSortedWorkspaceRootResources.mockReturnValue(
      new Promise(resolve => {
        resolveRoots = resolve;
      })
    );

    await act(async () => {
      root.render(
        <MoveToForm resourceIds={['source']} namespaceId="namespace" />
      );
    });
    expect(container.textContent).toBe('loading');

    await act(async () => resolveRoots({}));
    expect(container.textContent).toBe('resource_picker.empty');
  });

  it('reports root loading failures', async () => {
    const error = new Error('network');
    const consoleError = jest.spyOn(console, 'error').mockImplementation();
    fetchSortedWorkspaceRootResources.mockRejectedValue(error);

    await act(async () => {
      root.render(
        <MoveToForm resourceIds={['source']} namespaceId="namespace" />
      );
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      'resource_picker.load_failed'
    );
    expect(consoleError).toHaveBeenCalledWith(
      'Failed to load move target roots',
      error
    );
  });

  const folder = {
    id: 'target',
    name: 'Target',
    parent_id: 'root',
    resource_type: 'folder' as const,
    has_children: true,
  };
  const roots = {
    private: { ...folder, id: 'root', parent_id: null, children: [folder] },
  };

  it('keeps a manually expanded branch when the same source is passed again', async () => {
    fetchSortedWorkspaceRootResources.mockResolvedValue(roots);
    jest.mocked(fetchChildren).mockResolvedValue([
      {
        ...folder,
        id: 'nested',
        name: 'Nested folder',
        parent_id: folder.id,
        space_type: 'private',
        has_children: false,
      },
    ]);
    const render = (id: string) =>
      act(async () => {
        root.render(<MoveToForm resourceIds={[id]} namespaceId="namespace" />);
      });

    await render('source');
    const toggle = container.querySelector<HTMLButtonElement>(
      '[aria-label="resource_picker.expand_resource"]'
    );
    expect(toggle).not.toBeNull();
    await act(async () => toggle!.click());
    expect(container.textContent).toContain('Nested folder');

    await render('source');
    expect(fetchSortedWorkspaceRootResources).toHaveBeenCalledTimes(1);
    expect(fetchChildren).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Nested folder');

    await render('target');
    expect(container.textContent).not.toContain('Target');
  });

  it('preserves search results across equivalent batch updates and applies changed exclusions', async () => {
    jest.useFakeTimers();
    fetchSortedWorkspaceRootResources.mockResolvedValue(roots);
    jest.mocked(searchResources).mockResolvedValue([folder]);
    const render = (disabledTargetIds: string[]) =>
      act(async () => {
        root.render(
          <MoveToForm
            namespaceId="namespace"
            resourceIds={['source']}
            showDisabledTargets
            disabledTargetIds={disabledTargetIds}
          />
        );
      });

    await render(['source', 'child']);
    const input = container.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!.call(input, 'Target');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      jest.advanceTimersByTime(1000);
    });
    const target = () =>
      container.querySelector<HTMLButtonElement>('button[aria-pressed]');
    expect(searchResources).toHaveBeenCalledTimes(1);
    expect(target()?.textContent).toBe('Target');
    expect(target()?.disabled).toBe(false);

    await render(['child', 'source']);
    expect(fetchSortedWorkspaceRootResources).toHaveBeenCalledTimes(1);
    expect(searchResources).toHaveBeenCalledTimes(1);

    await render(['source', 'target']);
    expect(target()?.disabled).toBe(true);
  });
});
