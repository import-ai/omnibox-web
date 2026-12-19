/** @jest-environment jsdom */

import { act, type ButtonHTMLAttributes } from 'react';
import type { Root } from 'react-dom/client';
import { createRoot } from 'react-dom/client';

import * as buttons from '@/lib/buttonInteraction';

import DecisionInput from './DecisionInput';
import type { ApprovalMode } from './types';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('@/page/chat/components/ToolCallArgs', () => ({
  ToolCallArgs: () => null,
}));

jest.mock('@/lib/toolArgs', () => ({ processArgs: () => [] }));

jest.mock('@/components/button', () => ({
  Button: (props: ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props} />
  ),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const interrupts = [
  { name: 'create_resource', args: {}, decisions: ['approve', 'reject'] },
];

describe('DecisionInput keyboard shortcuts', () => {
  let container: HTMLDivElement;
  let root: Root;
  let sendButton: HTMLButtonElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    // Stands in for the composer's send button next to the card.
    sendButton = document.createElement('button');
    document.body.appendChild(sendButton);
    root = createRoot(container);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    act(() => root.unmount());
    container.remove();
    sendButton.remove();
  });

  async function render(
    sendMessage: jest.Mock,
    approvalMode: ApprovalMode = 'manual'
  ) {
    await act(async () =>
      root.render(
        <DecisionInput
          interrupts={interrupts as never}
          approvalMode={approvalMode}
          sendMessage={sendMessage}
        />
      )
    );
  }

  function press(key: string, target: EventTarget = document.body) {
    act(() => {
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true })
      );
    });
  }

  it('uses the event that submits a manual decision', async () => {
    jest.spyOn(buttons, 'currentClickId').mockReturnValue('approve-click');
    const sendMessage = jest.fn();
    await render(sendMessage);
    const approve = [...container.querySelectorAll('button')].find(button =>
      button.textContent?.includes('chat.decision.approve')
    )!;
    act(() => approve.click());
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        decisions: [{ type: 'approve' }],
        posthogEventId: 'approve-click',
      })
    );
  });

  it('does not borrow a click when auto-approving', async () => {
    const click = jest
      .spyOn(buttons, 'currentClickId')
      .mockReturnValue('unrelated');
    const sendMessage = jest.fn();
    await render(sendMessage, 'auto_approve');
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][0]).not.toHaveProperty('posthogEventId');
    expect(click).not.toHaveBeenCalled();
  });

  it('ignores Enter and Space pressed on a focused composer control', async () => {
    const sendMessage = jest.fn();
    await render(sendMessage);

    sendButton.focus();
    press('Enter', sendButton);
    press(' ', sendButton);

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('uses the keyboard activation when Enter submits a decision', async () => {
    const capture = jest.fn(() => 'keyboard-event');
    buttons.installButtonTracking(
      action =>
        action === 'chat_decision_select'
          ? { button_id: 'decision' }
          : undefined,
      capture
    );
    const sendMessage = jest.fn();
    await render(sendMessage);

    (document.activeElement as HTMLElement | null)?.blur();
    press('Enter');

    expect(capture).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        decisions: [{ type: 'approve' }],
        posthogEventId: 'keyboard-event',
      })
    );
  });

  it('decides with Enter while a button of the card has focus', async () => {
    const sendMessage = jest.fn();
    await render(sendMessage);

    const reject = [...container.querySelectorAll('button')].find(button =>
      button.textContent?.includes('chat.decision.reject')
    ) as HTMLButtonElement;
    reject.focus();
    press('Enter', reject);

    expect(sendMessage).toHaveBeenCalledTimes(1);
  });
});
