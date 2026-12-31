/** @jest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import {
  createGuideRequest,
  useGuideAnchor,
  useGuideDismissal,
  useUploadGuide,
} from './uploadGuide';

jest.mock('sonner', () => ({ toast: { info: jest.fn() } }));
jest.mock('i18next', () => ({ t: (key: string) => key }));

function Anchor({ space }: { space: string }) {
  const { guide, buttonRef, onMenuChange } = useGuideAnchor('ns', space, false);
  return (
    <button
      ref={buttonRef}
      data-upload-guide-anchor={guide?.id}
      onClick={() => onMenuChange(guide?.phase !== 'menu')}
    >
      {guide?.phase}
    </button>
  );
}
function TestGuide() {
  useGuideDismissal();
  return (
    <>
      <Anchor space="private" />
      <Anchor space="teamspace" />
    </>
  );
}

test.each(['gift', 'tasks'] as const)(
  '%s opens once, stays until dismissal and only transfers to the personal menu',
  taskModule => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    jest.useFakeTimers();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const hitTest = document.elementFromPoint;
    const { start, dismiss } = useUploadGuide.getState();
    try {
      act(() => root.render(<TestGuide />));
      const [personal, team] = host.querySelectorAll('button');
      personal.scrollIntoView = jest.fn();
      personal.getBoundingClientRect = () =>
        ({ width: 16, height: 16, left: 0, top: 0 }) as DOMRect;
      document.elementFromPoint = () => personal;
      const request = createGuideRequest(taskModule);
      act(() => start('ns', request));
      expect(createGuideRequest(taskModule).id).toBe(request.id);
      act(() => jest.advanceTimersByTime(100));
      expect(personal.textContent).toBe('visible');
      expect(team.textContent).toBe('');
      act(() => start('ns', createGuideRequest(taskModule)));
      act(() => jest.advanceTimersByTime(60000));
      expect(personal.textContent).toBe('visible');
      expect(personal.scrollIntoView).toHaveBeenCalledTimes(1);
      act(() =>
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      );
      expect(useUploadGuide.getState().guide).toBeNull();
      const next = createGuideRequest(taskModule);
      expect(next.id).not.toBe(request.id);
      act(() => start('ns', next));
      act(() =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      );
      expect(useUploadGuide.getState().guide).toBeNull();
      act(() => start('ns', createGuideRequest(taskModule)));
      act(() => jest.advanceTimersByTime(100));
      act(() => personal.click());
      expect(personal.textContent).toBe('menu');
      act(() => personal.click());
      expect(useUploadGuide.getState().guide).toBeNull();
    } finally {
      act(() => root.unmount());
      dismiss();
      host.remove();
      document.elementFromPoint = hitTest;
      jest.useRealTimers();
    }
  }
);
