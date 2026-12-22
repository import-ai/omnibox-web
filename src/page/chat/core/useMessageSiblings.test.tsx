/** @jest-environment jsdom */

import { act } from 'react';
import { createRoot } from 'react-dom/client';

import { createMessageOperator } from './messageOperator';
import { useMessageSiblings } from './useMessageSiblings';

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

it('renders an unsaved user message without conversation navigation', async () => {
  const container = document.createElement('div');
  const root = createRoot(container);
  function PendingMessage() {
    const { hasSiblings, handlePrevious, handleNext } =
      useMessageSiblings('pending-home-query');
    return (
      <button
        onClick={() => {
          handlePrevious();
          handleNext();
        }}
      >
        {hasSiblings ? 'Navigate' : 'Pending'}
      </button>
    );
  }
  try {
    await act(async () => root.render(<PendingMessage />));
    expect(container.textContent).toBe('Pending');
    await act(async () => container.querySelector('button')!.click());
    expect(container.textContent).toBe('Pending');
  } finally {
    await act(async () => root.unmount());
  }
});

it('pages back and forward and never activates the first branch for an unknown ID', () => {
  const root = createRoot(document.createElement('div'));
  let nav!: ReturnType<typeof useMessageSiblings>;
  const activate = jest.fn();
  const operator = {
    ...createMessageOperator({ id: 'c', mapping: {} }, () => undefined),
    getSiblings: () => ['a', 'b'],
    activate,
  };
  function Page({ id }: { id: string }) {
    nav = useMessageSiblings(id, operator);
    return null;
  }
  const show = (id: string) =>
    act(() => {
      root.render(<Page id={id} />);
    });
  try {
    show('b');
    expect(nav.currentIndex).toBe(1);
    nav.handleNext();
    nav.handlePrevious();
    show('a');
    expect(nav.currentIndex).toBe(0);
    nav.handlePrevious();
    nav.handleNext();
    show('stale');
    expect(nav.hasSiblings).toBe(false);
    nav.handlePrevious();
    nav.handleNext();
    expect(activate.mock.calls).toEqual([['a'], ['b']]);
  } finally {
    act(() => root.unmount());
  }
});
