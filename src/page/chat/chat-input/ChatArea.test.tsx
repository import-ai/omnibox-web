/** @jest-environment jsdom */

import * as React from 'react';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import { http } from '@/lib/request';
import { PendingDecisionNotRejected } from '@/page/chat/conversation/pendingDecisionSend';

import { clearChatInputDraft } from './chatInputDraft';
import {
  isChatSubmissionPreparing,
  useChatSubmissionStore,
} from './chatSubmissionStore';
import ChatArea from './index';

jest.mock('./ThinkingLevelSelector', () => ({
  __esModule: true,
  default: ({
    onChange,
    onLevelCommit,
    onGroupChange,
    group,
    basicUnsupported,
    surface,
  }: {
    onChange: (level: string) => void;
    onLevelCommit?: (level: string) => void;
    onGroupChange: (group: string) => void;
    group?: string;
    basicUnsupported?: boolean;
    surface?: string;
  }) => (
    <>
      <button data-testid="select-high" onClick={() => onChange('basic.high')}>
        High
      </button>
      <button data-testid="preview-pro" onClick={() => onChange('pro.high')}>
        Preview Pro
      </button>
      <button
        data-testid="commit-pro"
        onClick={() => onLevelCommit?.('pro.high')}
      >
        Commit Pro
      </button>
      <button
        data-testid="preview-basic"
        onClick={() => onChange('basic.high')}
      >
        Preview Basic
      </button>
      <button
        data-testid="commit-basic"
        onClick={() => onLevelCommit?.('basic.high')}
      >
        Commit Basic
      </button>
      <button
        data-testid="select-default"
        onClick={() => onGroupChange('default')}
      >
        Default
      </button>
      <span data-testid="thinking-group" data-surface={surface}>
        {group}
      </span>
      <span data-testid="basic-unsupported">
        {String(Boolean(basicUnsupported))}
      </span>
    </>
  ),
}));
jest.mock('@/lib/request', () => ({
  http: { get: jest.fn().mockResolvedValue({}) },
}));

const mockInputClear = jest.fn();
const mockRestore = jest.fn();
let mockMounts = 0;
// Stands in for the editor document: the text plus a resource mention.
const mockMention = { id: 'doc-1', start: 0, end: 7 };
const mockResourceInsert = jest.fn();
let mockDropSpec: {
  drop: (item: unknown, monitor: { getItemType: () => string }) => void;
};
let mockQueryChange: (value: string) => void;

jest.mock('react-dnd', () => ({
  useDrop: (spec: typeof mockDropSpec) => {
    mockDropSpec = spec;
    return [{ isResourceOver: false }, jest.fn()];
  },
}));

jest.mock('react-dnd-html5-backend', () => ({ NativeTypes: { FILE: 'file' } }));
jest.mock('sonner', () => ({ toast: { error: jest.fn() } }));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('@/components/resourcePicker', () => ({
  WorkspaceResourcePicker: () => null,
}));

jest.mock('@/page/chat/chatStore', () => ({
  useChatStore: (selector: (state: { inputResetNonce: number }) => unknown) =>
    selector({ inputResetNonce: 0 }),
}));

jest.mock('./ApprovalModeSelect', () => ({
  __esModule: true,
  default: ({ surface }: { surface?: string }) => (
    <span data-testid="approval" data-surface={surface} />
  ),
}));
jest.mock('./AgentCreditsIndicator', () => ({
  __esModule: true,
  default: ({
    namespaceId,
    isGenerating,
  }: {
    namespaceId: string;
    isGenerating?: boolean;
  }) => (
    <span
      data-testid="agent-credits"
      data-namespace={namespaceId}
      data-generating={String(!!isGenerating)}
    />
  ),
}));
jest.mock('./DecisionInput', () => ({
  __esModule: true,
  default: ({ sendMessage }: { sendMessage: (params: unknown) => void }) => (
    <button
      data-testid="resume"
      onClick={() =>
        sendMessage({ query: '', decisions: [{ type: 'approve' }] })
      }
    >
      Resume
    </button>
  ),
}));

jest.mock('./ChatInput', () => ({
  __esModule: true,
  default: React.forwardRef(function MockChatInput(
    props: {
      disabled: boolean;
      images: Array<{ id: string }>;
      onImageRemove: (id: string) => void;
      onSend: () => void;
      onChange: (value: string) => void;
      value: string;
    },
    ref: React.ForwardedRef<unknown>
  ) {
    mockQueryChange = props.onChange;
    React.useEffect(() => {
      mockMounts += 1;
    }, []);
    React.useImperativeHandle(ref, () => ({
      clear: mockInputClear,
      getDisplayParts: () => [{ type: 'text', text: props.value }],
      getState: () => ({
        displayText: props.value,
        mentions: props.value ? [mockMention] : [],
        toolRanges: [],
      }),
      restore: (state: { displayText: string }) => {
        mockRestore(state);
        props.onChange(state.displayText);
      },
      insertResource: mockResourceInsert,
      rememberSelection: jest.fn(),
      toggleTool: jest.fn(),
    }));
    return (
      <div>
        <textarea
          data-testid="composer"
          disabled={props.disabled}
          value={props.value}
          readOnly
          onKeyDown={event => {
            if (event.key === 'Enter' && !props.disabled) {
              event.preventDefault();
              props.onSend();
            }
          }}
        />
        <span data-testid="image-count">{props.images.length}</span>
        {props.images[0] && (
          <button
            data-testid="remove-image"
            onClick={() => props.onImageRemove(props.images[0].id)}
          >
            remove
          </button>
        )}
      </div>
    );
  }),
}));

jest.mock('./ChatTool', () => ({
  __esModule: true,
  default: ({
    imageUploadDisabled,
    surface,
    onImageSelect,
  }: {
    imageUploadDisabled?: boolean;
    surface?: string;
    onImageSelect: (files: File[]) => void;
  }) => (
    <button
      data-testid="add-image"
      data-surface={surface}
      disabled={imageUploadDisabled}
      onClick={() =>
        onImageSelect([new File(['image'], 'image.png', { type: 'image/png' })])
      }
    >
      add image
    </button>
  ),
}));

jest.mock('./ChatAction', () => ({
  __esModule: true,
  default: ({
    disabled,
    disabledReason,
    surface,
    onSend,
  }: {
    disabled: boolean;
    disabledReason?: string;
    surface?: string;
    onSend: () => void;
  }) => (
    <button
      data-disabled-reason={disabledReason}
      data-testid="send"
      data-surface={surface}
      disabled={disabled}
      onClick={onSend}
    >
      send
    </button>
  ),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(globalThis, 'structuredClone', {
  configurable: true,
  value: <T,>(value: T): T => value,
});

describe('ChatArea', () => {
  let container: HTMLDivElement;
  let root: Root;
  let createObjectURL: jest.Mock;
  let revokeObjectURL: jest.Mock;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    useChatSubmissionStore.setState({ pending: {} });
    clearChatInputDraft('/namespace-a');
    clearChatInputDraft('conversation-a');
    clearChatInputDraft('conversation-b');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    createObjectURL = jest.fn(() => 'blob:image');
    revokeObjectURL = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: revokeObjectURL,
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  it.each(['home', 'conversation'] as const)(
    'passes explicit %s context to every shared control, even before messages load',
    async surface => {
      (http.get as jest.Mock).mockResolvedValue({
        basic: {
          default: { edition: 'basic', level: 'low' },
          levels: [{ edition: 'basic', level: 'low' }],
        },
      });
      await act(async () =>
        root.render(
          <ChatArea
            composerSurface={surface}
            loading={false}
            messages={[]}
            navigatePrefix="/namespace-a"
            selectedResources={[]}
            setSelectedResources={jest.fn()}
            sendMessage={jest.fn()}
          />
        )
      );
      for (const id of ['add-image', 'approval', 'thinking-group', 'send']) {
        expect(
          container
            .querySelector(`[data-testid="${id}"]`)
            ?.getAttribute('data-surface')
        ).toBe(surface);
      }
    }
  );
  it('sends the selected Basic strength after typing and remembers it', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      basic: {
        default: { edition: 'basic', level: 'low' },
        levels: [
          { edition: 'basic', level: 'low' },
          { edition: 'basic', level: 'high' },
        ],
      },
    });
    const sendMessage = jest.fn();
    const onThinkingSelectionChange = jest.fn();
    await act(async () =>
      root.render(
        <ChatArea
          onThinkingSelectionChange={onThinkingSelectionChange}
          initialQuery="hello"
          loading={false}
          messages={[]}
          navigatePrefix="/namespace-a"
          selectedResources={[]}
          sendMessage={sendMessage}
          setSelectedResources={jest.fn()}
        />
      )
    );
    await act(async () =>
      (
        container.querySelector('[data-testid="select-high"]') as HTMLElement
      ).click()
    );
    await act(async () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click()
    );
    expect(onThinkingSelectionChange).toHaveBeenLastCalledWith({
      edition: 'basic',
      level: 'high',
    });
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ edition: 'basic', level: 'high' })
    );
    expect(
      JSON.parse(localStorage.getItem('thinking-level:/namespace-a')!)
    ).toEqual({ group: 'basic', step: 'basic.high' });
  });

  it('updates the credits indicator only after the model selection is committed', async () => {
    (http.get as jest.Mock).mockResolvedValueOnce({
      default: {
        default: { edition: 'basic', level: 'low' },
        levels: [
          { edition: 'basic', level: 'low' },
          { edition: 'basic', level: 'high' },
          { edition: 'pro', level: 'high' },
        ],
      },
    });
    await act(async () =>
      root.render(
        <ChatArea
          loading={false}
          messages={[]}
          namespaceId="namespace-a"
          navigatePrefix="/namespace-a"
          selectedResources={[]}
          sendMessage={jest.fn()}
          setSelectedResources={jest.fn()}
        />
      )
    );
    await act(async () => Promise.resolve());

    const credits = () =>
      container.querySelector('[data-testid="agent-credits"]');
    expect(credits()).toBeNull();

    await act(async () =>
      (
        container.querySelector('[data-testid="preview-pro"]') as HTMLElement
      ).click()
    );
    expect(credits()).toBeNull();

    await act(async () =>
      (
        container.querySelector('[data-testid="commit-pro"]') as HTMLElement
      ).click()
    );
    expect(credits()?.getAttribute('data-namespace')).toBe('namespace-a');

    await act(async () =>
      (
        container.querySelector('[data-testid="preview-basic"]') as HTMLElement
      ).click()
    );
    expect(credits()).not.toBeNull();

    await act(async () =>
      (
        container.querySelector('[data-testid="commit-basic"]') as HTMLElement
      ).click()
    );
    expect(credits()).toBeNull();
  });

  it('passes the generation state to the credits indicator', async () => {
    localStorage.setItem(
      'thinking-level:/namespace-a',
      JSON.stringify({ group: 'pro', step: 'pro.high' })
    );
    (http.get as jest.Mock).mockResolvedValueOnce({
      default: {
        default: { edition: 'pro', level: 'high' },
        levels: [
          { edition: 'basic', level: 'low' },
          { edition: 'pro', level: 'high' },
        ],
      },
    });

    await act(async () =>
      root.render(
        <ChatArea
          loading
          messages={[]}
          namespaceId="namespace-a"
          navigatePrefix="/namespace-a"
          selectedResources={[]}
          sendMessage={jest.fn()}
          setSelectedResources={jest.fn()}
        />
      )
    );
    await act(async () => Promise.resolve());

    expect(
      container
        .querySelector('[data-testid="agent-credits"]')
        ?.getAttribute('data-generating')
    ).toBe('true');
  });

  it('stays on Default when Agent 2.1 credits are exhausted', async () => {
    (http.get as jest.Mock).mockResolvedValue({
      basic: {
        default: { edition: 'basic', level: 'low' },
        levels: [{ edition: 'basic', level: 'low' }],
      },
      pro: {
        default: { edition: 'pro', level: 'low' },
        levels: [{ edition: 'pro', level: 'low' }],
      },
      default: {
        default: { edition: 'pro', level: 'low' },
        levels: [
          { edition: 'basic', level: 'low' },
          { edition: 'pro', level: 'low' },
        ],
      },
    });
    localStorage.setItem(
      'thinking-level:/namespace-a',
      JSON.stringify({ group: 'basic', step: 'basic.low' })
    );
    await act(async () =>
      root.render(
        <ChatArea
          proUnsupported
          initialQuery="hello"
          loading={false}
          messages={[]}
          navigatePrefix="/namespace-a"
          selectedResources={[]}
          sendMessage={jest.fn()}
          setSelectedResources={jest.fn()}
        />
      )
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());
    expect(
      container.querySelector('[data-testid="thinking-group"]')?.textContent
    ).toBe('basic');
    await act(async () => {
      (
        container.querySelector('[data-testid="select-default"]') as HTMLElement
      ).click();
    });
    expect(
      container.querySelector('[data-testid="thinking-group"]')?.textContent
    ).toBe('default');
    expect(
      JSON.parse(localStorage.getItem('thinking-level:/namespace-a')!)
    ).toEqual({ group: 'default', step: 'basic.low' });
  });

  it('resumes the interrupted Pro Max turn independently of the saved draft selection', async () => {
    localStorage.setItem(
      'thinking-level:/namespace-a',
      JSON.stringify({ group: 'basic', step: 'basic.low' })
    );
    const sendMessage = jest.fn();
    const messages = [
      {
        message: { role: 'user', content: 'Do it' },
        attrs: { edition: 'pro', level: 'max' },
      },
      {
        message: { role: 'assistant', content: '' },
        attrs: { tool_call: { interrupts: [{ id: 'approval' }] } },
      },
    ] as React.ComponentProps<typeof ChatArea>['messages'];
    await act(async () =>
      root.render(
        <ChatArea
          loading={false}
          messages={messages}
          navigatePrefix="/namespace-a"
          selectedResources={[]}
          setSelectedResources={jest.fn()}
          sendMessage={sendMessage}
        />
      )
    );
    await act(async () =>
      (container.querySelector('[data-testid="resume"]') as HTMLElement).click()
    );
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        edition: 'pro',
        level: 'max',
        decisions: [{ type: 'approve' }],
      })
    );
  });

  it('shows the text box next to pending decisions only when enabled', async () => {
    const messages = [
      { message: { role: 'user', content: 'Do it' }, attrs: {} },
      {
        message: { role: 'assistant', content: '' },
        attrs: { tool_call: { interrupts: [{ id: 'approval' }] } },
      },
    ] as React.ComponentProps<typeof ChatArea>['messages'];
    const render = (textWhilePending: boolean) =>
      act(async () =>
        root.render(
          <ChatArea
            loading={false}
            messages={messages}
            navigatePrefix="/namespace-a"
            selectedResources={[]}
            setSelectedResources={jest.fn()}
            sendMessage={jest.fn()}
            textWhilePending={textWhilePending}
          />
        )
      );

    await render(false);
    expect(container.querySelector('[data-testid="resume"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="composer"]')).toBeNull();

    await render(true);
    expect(container.querySelector('[data-testid="resume"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="composer"]')).not.toBeNull();
    expect(
      (container.querySelector('[data-testid="send"]') as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  const pendingMessages = [
    { message: { role: 'user', content: 'Do it' }, attrs: {} },
    {
      message: { role: 'assistant', content: '' },
      attrs: { tool_call: { interrupts: [{ id: 'approval' }] } },
    },
  ] as React.ComponentProps<typeof ChatArea>['messages'];
  const welcome = {
    type: 'resource',
    resource: { id: 'doc-1', name: 'Welcome' },
  } as unknown as React.ComponentProps<
    typeof ChatArea
  >['selectedResources'][number];

  function renderArea(
    sendMessage: jest.Mock,
    messages: React.ComponentProps<typeof ChatArea>['messages'],
    setSelectedResources = jest.fn()
  ) {
    return act(async () =>
      root.render(
        <ChatArea
          initialQuery="一句话总结这个文档"
          loading={false}
          messages={messages}
          navigatePrefix="/namespace-a"
          selectedResources={[welcome]}
          setSelectedResources={setSelectedResources}
          sendMessage={sendMessage}
          textWhilePending
        />
      )
    );
  }

  const composerValue = () =>
    (container.querySelector('[data-testid="composer"]') as HTMLTextAreaElement)
      .value;
  const clickSend = () =>
    act(async () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click()
    );

  it.each([
    ['a pending decision on the page', pendingMessages],
    ['a pending decision found while sending', []],
  ])(
    'keeps the exact draft when %s cannot be rejected',
    async (_case, messages) => {
      const sendMessage = jest
        .fn()
        .mockRejectedValue(new PendingDecisionNotRejected(false));
      await renderArea(
        sendMessage,
        messages as React.ComponentProps<typeof ChatArea>['messages']
      );

      await clickSend();

      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          query: '一句话总结这个文档',
          selectedResources: [welcome],
        })
      );
      if (messages.length) {
        expect(mockInputClear).not.toHaveBeenCalled();
        expect(mockRestore).not.toHaveBeenCalled();
      } else {
        expect(mockInputClear).toHaveBeenCalledTimes(1);
        expect(mockRestore).toHaveBeenCalledWith({
          displayText: '一句话总结这个文档',
          mentions: [mockMention],
          toolRanges: [],
        });
      }
      expect(composerValue()).toBe('一句话总结这个文档');
    }
  );

  it('keeps a conversation draft until the server accepts it', async () => {
    const sendMessage = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined);
    await act(async () =>
      root.render(
        <ChatArea
          composerSurface="conversation"
          initialQuery="保留这条草稿"
          navigatePrefix="/namespace-a"
          loading={false}
          messages={[]}
          selectedResources={[]}
          setSelectedResources={jest.fn()}
          sendMessage={sendMessage}
        />
      )
    );
    await clickSend();
    expect(composerValue()).toBe('保留这条草稿');
    expect(mockInputClear).not.toHaveBeenCalled();
    await clickSend();
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(composerValue()).toBe('');
  });

  it('leaves text typed during a held send alone', async () => {
    let refuse!: () => void;
    const sendMessage = jest.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          refuse = () => reject(new PendingDecisionNotRejected(false));
        })
    );
    await renderArea(sendMessage, []);

    await clickSend();
    expect(composerValue()).toBe('');
    await act(async () => mockQueryChange('bar'));
    await act(async () => refuse());

    expect(mockRestore).not.toHaveBeenCalled();
    expect(composerValue()).toBe('bar');
  });

  it('clears a resource draft when it is sent without a pending decision', async () => {
    const setSelectedResources = jest.fn();
    await renderArea(
      jest.fn().mockResolvedValue(undefined),
      [],
      setSelectedResources
    );

    await clickSend();

    expect(mockInputClear).toHaveBeenCalledTimes(1);
    expect(setSelectedResources).toHaveBeenCalledWith([]);
    expect(composerValue()).toBe('');
    expect(mockRestore).not.toHaveBeenCalled();
  });

  it('keeps one editor while the decision card comes and goes', async () => {
    mockMounts = 0;
    await renderArea(jest.fn(), pendingMessages);
    expect(container.querySelector('[data-testid="resume"]')).not.toBeNull();

    await renderArea(jest.fn(), pendingMessages.slice(0, 1));
    expect(container.querySelector('[data-testid="resume"]')).toBeNull();
    await renderArea(jest.fn(), pendingMessages);

    expect(mockMounts).toBe(1);
  });

  it('keeps a rich steer draft on rejection and clears it after delivery', async () => {
    const steerMessage = jest
      .fn()
      .mockRejectedValueOnce(new Error('Run finished'))
      .mockResolvedValueOnce(undefined);
    const sendMessage = jest.fn();
    await act(async () =>
      root.render(
        <ChatArea
          loading
          initialQuery="follow up"
          messages={[]}
          navigatePrefix="/ns"
          selectedResources={[]}
          setSelectedResources={jest.fn()}
          sendMessage={sendMessage}
          steerMessage={steerMessage}
        />
      )
    );
    await act(async () =>
      (
        container.querySelector('[data-testid="add-image"]') as HTMLElement
      ).click()
    );
    const send = () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click();
    await act(async () => send());
    expect(
      (container.querySelector('textarea') as HTMLTextAreaElement).value
    ).toBe('follow up');
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('1');
    await act(async () => send());
    expect(steerMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        query: 'follow up',
        images: [expect.objectContaining({ name: 'image.png' })],
      })
    );
    expect(sendMessage).not.toHaveBeenCalled();
    expect(
      (container.querySelector('textarea') as HTMLTextAreaElement).value
    ).toBe('');
  });

  it.each(['Enter', 'click', 'mixed'])(
    'keeps images until prepared and blocks same-batch %s sends',
    async method => {
      const sendMessage = jest.fn(
        async ({ onImagesUploaded }: { onImagesUploaded?: () => void }) => {
          onImagesUploaded?.();
          return new Promise<void>(() => undefined);
        }
      );

      await act(async () =>
        root.render(
          <ChatArea
            initialQuery="hello"
            loading={false}
            messages={[]}
            navigatePrefix="/namespace-a"
            namespaceId="namespace-a"
            selectedResources={[]}
            sendMessage={sendMessage}
            setSelectedResources={jest.fn()}
          />
        )
      );

      await act(async () => {
        (
          container.querySelector('[data-testid="add-image"]') as HTMLElement
        ).click();
      });
      expect(
        container.querySelector('[data-testid="image-count"]')?.textContent
      ).toBe('1');

      const composer = container.querySelector(
        '[data-testid="composer"]'
      ) as HTMLTextAreaElement;
      await act(async () => {
        const button = container.querySelector(
          '[data-testid="send"]'
        ) as HTMLButtonElement;
        for (let index = 0; index < 3; index++) {
          if (method === 'click' || (method === 'mixed' && index === 1)) {
            button.click();
          } else {
            composer.dispatchEvent(
              new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })
            );
          }
        }
      });

      expect(sendMessage).toHaveBeenCalledTimes(1);
      expect(mockInputClear).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:image');
      expect(composer.value).toBe('');
      expect(
        container.querySelector('[data-testid="image-count"]')?.textContent
      ).toBe('0');
      expect(
        (container.querySelector('[data-testid="send"]') as HTMLButtonElement)
          .disabled
      ).toBe(true);

      await act(async () => {
        composer.dispatchEvent(
          new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })
        );
      });
      expect(sendMessage).toHaveBeenCalledTimes(1);
    }
  );

  it.each(['resolve', 'reject'] as const)(
    'blocks new text while pending and unlocks after %s',
    async outcome => {
      let finish!: () => void;
      const sendMessage = jest
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<void>((resolve, reject) => {
              finish = () =>
                outcome === 'resolve'
                  ? resolve()
                  : reject(new Error('request failed'));
            })
        )
        .mockResolvedValue(undefined);
      await act(async () =>
        root.render(
          <ChatArea
            initialQuery="hello"
            loading={false}
            messages={[]}
            navigatePrefix="/namespace-a"
            selectedResources={[]}
            setSelectedResources={jest.fn()}
            sendMessage={sendMessage}
          />
        )
      );
      const button = container.querySelector(
        '[data-testid="send"]'
      ) as HTMLButtonElement;
      await act(async () => button.click());
      await act(async () => mockQueryChange('next message'));
      expect(button.disabled).toBe(true);
      await act(async () => button.click());
      expect(sendMessage).toHaveBeenCalledTimes(1);
      await act(async () => finish());
      expect(button.disabled).toBe(false);
      await act(async () => button.click());
      expect(sendMessage).toHaveBeenCalledTimes(2);
    }
  );

  it.each([false, true])(
    'validates pasted and dropped files (disabled: %s)',
    async imageUploadDisabled => {
      await act(async () =>
        root.render(
          <ChatArea
            loading={false}
            messages={[]}
            navigatePrefix="/namespace-a"
            imageUploadDisabled={imageUploadDisabled}
            selectedResources={[]}
            setSelectedResources={jest.fn()}
            sendMessage={jest.fn()}
          />
        )
      );
      const image = new File(['image'], 'image.png', { type: 'image/png' });
      const invalid = new File(['text'], 'file.txt', { type: 'text/plain' });
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', {
        value: { files: [image, invalid], getData: () => 'keep text' },
      });
      await act(async () =>
        container.querySelector('textarea')!.dispatchEvent(paste)
      );
      expect(paste.defaultPrevented).toBe(false);
      await act(async () =>
        mockDropSpec.drop(
          { files: [image, invalid] },
          { getItemType: () => 'file' }
        )
      );
      expect(
        container.querySelector('[data-testid="image-count"]')?.textContent
      ).toBe(imageUploadDisabled ? '0' : '2');
      expect(createObjectURL).toHaveBeenCalledTimes(
        imageUploadDisabled ? 0 : 2
      );
    }
  );

  it('still inserts dragged workspace resources as context', async () => {
    await act(async () =>
      root.render(
        <ChatArea
          loading={false}
          messages={[]}
          navigatePrefix="/namespace-a"
          selectedResources={[]}
          setSelectedResources={jest.fn()}
          sendMessage={jest.fn()}
        />
      )
    );
    await act(async () =>
      mockDropSpec.drop(
        { id: 'resource-1', name: 'Document', resource_type: 'doc' },
        { getItemType: () => 'card' }
      )
    );
    expect(mockResourceInsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'resource-1' })
    );
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('sends the latest onboarding query after refreshing untouched text', async () => {
    const sendMessage = jest.fn().mockResolvedValue(undefined);
    const renderComposer = (onboardingQuery?: string) => (
      <ChatArea
        composerSurface="home"
        onboardingQuery={onboardingQuery}
        loading={false}
        messages={[]}
        navigatePrefix="/namespace-a"
        selectedResources={[]}
        setSelectedResources={jest.fn()}
        sendMessage={sendMessage}
      />
    );

    await act(async () => root.render(renderComposer()));
    await act(async () => root.render(renderComposer('Save the example')));
    await act(async () =>
      root.render(renderComposer('Save the updated example'))
    );
    await act(async () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click()
    );

    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        query: 'Save the updated example',
        isOnboardingQuery: true,
        approvalMode: 'auto_approve',
      })
    );
  });

  it('keeps text and images after upload failure, then clears once prepared', async () => {
    const sendMessage = jest
      .fn()
      .mockRejectedValueOnce(new Error('upload failed'))
      .mockImplementationOnce(async ({ onImagesUploaded }) =>
        onImagesUploaded()
      );
    await act(async () =>
      root.render(
        <ChatArea
          initialQuery="hello"
          loading={false}
          messages={[]}
          navigatePrefix="/namespace-a"
          selectedResources={[]}
          setSelectedResources={jest.fn()}
          sendMessage={sendMessage}
        />
      )
    );
    await act(async () =>
      (
        container.querySelector('[data-testid="add-image"]') as HTMLElement
      ).click()
    );
    await act(async () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click()
    );
    expect(
      (container.querySelector('textarea') as HTMLTextAreaElement).value
    ).toBe('hello');
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('1');
    expect(revokeObjectURL).not.toHaveBeenCalled();
    await act(async () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click()
    );
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('0');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:image');
  });

  it('restores unsent images after a pane handoff with new object URLs and unique IDs', async () => {
    const sendMessage = jest.fn();
    const renderComposer = () => (
      <ChatArea
        initialQuery="hello"
        loading={false}
        messages={[]}
        navigatePrefix="/namespace-a"
        approvalModeResetKey="conversation-a"
        selectedResources={[]}
        setSelectedResources={jest.fn()}
        sendMessage={sendMessage}
      />
    );
    await act(async () => root.render(renderComposer()));
    await act(async () =>
      (
        container.querySelector('[data-testid="add-image"]') as HTMLElement
      ).click()
    );
    await act(async () => root.render(null));
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    createObjectURL.mockReturnValue('blob:restored-image');
    await act(async () => root.render(renderComposer()));
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('1');
    await act(async () =>
      (
        container.querySelector('[data-testid="add-image"]') as HTMLElement
      ).click()
    );
    await act(async () =>
      (
        container.querySelector('[data-testid="remove-image"]') as HTMLElement
      ).click()
    );
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('1');
    await act(async () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click()
    );
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        images: [
          expect.objectContaining({
            url: 'blob:restored-image',
            file: expect.any(File),
          }),
        ],
      })
    );
    await act(async () => root.render(null));
    await act(async () => root.render(renderComposer()));
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('0');
  });

  it('isolates image drafts by conversation and account', async () => {
    const renderComposer = (scope: string) => (
      <ChatArea
        key={scope}
        loading={false}
        messages={[]}
        navigatePrefix="/namespace-a"
        approvalModeResetKey={scope}
        selectedResources={[]}
        setSelectedResources={jest.fn()}
        sendMessage={jest.fn()}
      />
    );
    localStorage.setItem('uid', 'user-a');
    await act(async () => root.render(renderComposer('conversation-a')));
    await act(async () =>
      (
        container.querySelector('[data-testid="add-image"]') as HTMLElement
      ).click()
    );
    await act(async () => root.render(renderComposer('conversation-b')));
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('0');
    await act(async () => root.render(renderComposer('conversation-a')));
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('1');
    await act(async () => root.render(null));
    localStorage.setItem('uid', 'user-b');
    await act(async () => root.render(renderComposer('conversation-a')));
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('0');
  });

  it('blocks sending existing images after agent credits are exhausted', async () => {
    const props = {
      initialQuery: 'hello',
      loading: false,
      messages: [],
      navigatePrefix: '/namespace-a',
      namespaceId: 'namespace-a',
      selectedResources: [],
      sendMessage: jest.fn(),
      setSelectedResources: jest.fn(),
    };

    await act(async () => root.render(<ChatArea {...props} />));
    await act(async () => {
      (
        container.querySelector('[data-testid="add-image"]') as HTMLElement
      ).click();
    });

    await act(async () =>
      root.render(<ChatArea {...props} imageUploadDisabled />)
    );

    const sendButton = container.querySelector(
      '[data-testid="send"]'
    ) as HTMLButtonElement;
    expect(sendButton.disabled).toBe(true);
    expect(sendButton.dataset.disabledReason).toBe(
      'chat.image.agent_1_1_unsupported'
    );
    expect(
      container.querySelector('[data-testid="image-count"]')?.textContent
    ).toBe('1');

    await act(async () => {
      (
        container.querySelector('[data-testid="remove-image"]') as HTMLElement
      ).click();
    });
    expect(sendButton.disabled).toBe(false);
  });

  it('marks Agent 1.1 as unsupported while composer images are present', async () => {
    (http.get as jest.Mock).mockResolvedValue({
      pro: {
        default: { edition: 'pro', level: 'low' },
        levels: [{ edition: 'pro', level: 'low' }],
      },
    });
    await act(async () =>
      root.render(
        <ChatArea
          initialQuery="hello"
          loading={false}
          messages={[]}
          navigatePrefix="/namespace-a"
          namespaceId="namespace-a"
          selectedResources={[]}
          sendMessage={jest.fn()}
          setSelectedResources={jest.fn()}
        />
      )
    );
    await act(async () => Promise.resolve());
    await act(async () => Promise.resolve());
    expect(
      container.querySelector('[data-testid="basic-unsupported"]')?.textContent
    ).toBe('false');
    await act(async () => {
      (
        container.querySelector('[data-testid="add-image"]') as HTMLElement
      ).click();
    });
    expect(
      container.querySelector('[data-testid="basic-unsupported"]')?.textContent
    ).toBe('true');
  });

  it('fills the composer from fillQuery without sending', async () => {
    const sendMessage = jest.fn();
    await act(async () =>
      root.render(
        <ChatArea
          fillQuery="推荐问题"
          loading={false}
          messages={[]}
          navigatePrefix="/namespace-a"
          selectedResources={[]}
          sendMessage={sendMessage}
          setSelectedResources={jest.fn()}
        />
      )
    );

    const composer = container.querySelector(
      '[data-testid="composer"]'
    ) as HTMLTextAreaElement;
    expect(composer.value).toBe('推荐问题');
    expect(sendMessage).not.toHaveBeenCalled();
  });
  it.each(['success', 'failure'] as const)(
    'blocks expansion through create/upload and releases after %s',
    async outcome => {
      let finish!: () => void;
      let uploaded!: () => void;
      const sendMessage = jest.fn(
        (params: { onImagesUploaded?: () => void }) =>
          new Promise<void>((resolve, reject) => {
            uploaded = () => params.onImagesUploaded?.();
            finish = () =>
              outcome === 'success'
                ? resolve()
                : reject(new Error('upload failed'));
          })
      );
      await act(async () =>
        root.render(
          <ChatArea
            initialQuery="hello"
            loading={false}
            messages={[]}
            namespaceId="namespace-a"
            navigatePrefix="/namespace-a"
            selectedResources={[]}
            setSelectedResources={jest.fn()}
            sendMessage={sendMessage}
          />
        )
      );
      await act(async () =>
        (
          container.querySelector('[data-testid="add-image"]') as HTMLElement
        ).click()
      );
      await act(async () =>
        (container.querySelector('[data-testid="send"]') as HTMLElement).click()
      );
      expect(isChatSubmissionPreparing('namespace-a')).toBe(true);
      if (outcome === 'success') {
        await act(async () => uploaded());
        expect(isChatSubmissionPreparing('namespace-a')).toBe(false);
        expect(
          container.querySelector('[data-testid="image-count"]')?.textContent
        ).toBe('0');
      }
      await act(async () => finish());
      expect(isChatSubmissionPreparing('namespace-a')).toBe(false);
      if (outcome === 'failure') {
        expect(
          container.querySelector('[data-testid="image-count"]')?.textContent
        ).toBe('1');
        expect(
          (container.querySelector('textarea') as HTMLTextAreaElement).value
        ).toBe('hello');
        await act(async () =>
          (
            container.querySelector('[data-testid="send"]') as HTMLElement
          ).click()
        );
        expect(sendMessage).toHaveBeenCalledTimes(2);
        await act(async () => finish());
        expect(isChatSubmissionPreparing('namespace-a')).toBe(false);
      }
    }
  );

  it('does not allow a remounted composer to repeat an unfinished upload', async () => {
    let finish!: () => void;
    const sendMessage = jest.fn(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        })
    );
    const renderComposer = () => (
      <ChatArea
        initialQuery="hello"
        loading={false}
        messages={[]}
        namespaceId="namespace-a"
        navigatePrefix="/namespace-a"
        approvalModeResetKey="conversation-a"
        selectedResources={[]}
        setSelectedResources={jest.fn()}
        sendMessage={sendMessage}
      />
    );
    await act(async () => root.render(renderComposer()));
    await act(async () =>
      (
        container.querySelector('[data-testid="add-image"]') as HTMLElement
      ).click()
    );
    await act(async () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click()
    );
    await act(async () => root.render(null));
    await act(async () => root.render(renderComposer()));
    await act(async () =>
      (container.querySelector('[data-testid="send"]') as HTMLElement).click()
    );
    expect(sendMessage).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(isChatSubmissionPreparing('namespace-a')).toBe(false);
  });
});
