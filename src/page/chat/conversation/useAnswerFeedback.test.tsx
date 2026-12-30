/** @jest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { toast } from 'sonner';

import { TooltipProvider } from '@/components/tooltip';
import { installButtonTracking } from '@/lib/buttonInteraction';
import { capturePageView } from '@/lib/pageViews';
import { resolveProductButton } from '@/lib/productButtons';
import { http } from '@/lib/request';
import { getCopilotPanelLayout } from '@/page/copilot/useCopilotPanelLayout';

import { MessageStatus, OpenAIMessageRole } from '../core/types/chatResponse';
import type { AnswerFeedback, MessageDetail } from '../core/types/conversation';
import { AnswerFeedbackButtons } from '../messages/AnswerFeedbackButtons';
import { AnswerFeedbackContext } from './answerFeedback';
import { useAnswerFeedback } from './useAnswerFeedback';

jest.mock('@/const', () => ({ WEB_BUILD_VERSION: '41f6ac210' }));
jest.mock('@/lib/request', () => ({
  http: { get: jest.fn(), put: jest.fn() },
}));
jest.mock('./conversationCache', () => ({
  getCurrentUserId: () => localStorage.getItem('uid'),
}));
jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('posthog-js', () => ({ __loaded: true, capture: jest.fn() }));

const get = jest.mocked(http.get);
const put = jest.mocked(http.put);
const unavailable = jest.fn();
const capture = jest.fn();
const none: AnswerFeedback = { state: 'none', revision: 0 };
const like: AnswerFeedback = { state: 'like', revision: 1 };
const dislike: AnswerFeedback = { state: 'dislike', revision: 2 };
const answer: MessageDetail = {
  id: 'a',
  parent_id: 'q',
  children: [],
  clientKey: 1,
  message: { role: OpenAIMessageRole.ASSISTANT, content: 'Private reply' },
  status: MessageStatus.SUCCESS,
  feedback: none,
};
const timeout = { response: { status: 504 } };
const details = (feedback: AnswerFeedback) => ({
  mapping: { a: { feedback } },
});
const host = document.createElement('div');
let root: Root;
function Chat({ rows, active }: { rows: MessageDetail[]; active: boolean }) {
  const store = useAnswerFeedback(
    'ns',
    'chat',
    rows,
    false,
    active,
    unavailable
  );
  return (
    <AnswerFeedbackContext.Provider value={store}>
      <TooltipProvider>
        <AnswerFeedbackButtons messageId={rows.at(-1)!.id} />
      </TooltipProvider>
    </AnswerFeedbackContext.Provider>
  );
}
async function show(rows = [answer], active = true) {
  await act(async () => root.render(<Chat rows={rows} active={active} />));
}
const button = (index: number) => host.querySelectorAll('button')[index];
const click = async (index: number) => act(async () => button(index).click());
const pressed = () =>
  Array.from(
    host.querySelectorAll('button'),
    b => b.getAttribute('aria-pressed') === 'true'
  );
const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
function holdWrite() {
  let finish!: (value: unknown) => void;
  put.mockReturnValueOnce(
    new Promise(resolve => {
      finish = resolve;
    })
  );
  return () => act(async () => finish({ feedback: like }));
}

beforeAll(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  installButtonTracking(resolveProductButton, capture);
  document.body.append(host);
});
beforeEach(() => {
  jest.resetAllMocks();
  capture.mockImplementation(() => `event-${capture.mock.calls.length}`);
  capturePageView('chat_detail_page', {}, location.pathname);
  localStorage.setItem('uid', 'user');
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  delete host.dataset.productPanel;
  delete host.dataset.productSurface;
  delete host.dataset.productDialog;
  jest.useRealTimers();
});

it.each([undefined, 1440, 900, 390])(
  'links three clicks to three writes and silently undoes (panel width %s)',
  checkFeedback
);

async function checkFeedback(width?: number) {
  const modal = width && getCopilotPanelLayout(width).mode !== 'split';
  const surface = modal ? 'copilot_overlay_dialog' : 'chat_detail_page';
  if (width) {
    capturePageView('resource_detail_page', {}, location.pathname);
    host.dataset.productPanel = '';
    host.dataset.productSurface = 'chat_detail_page';
    if (modal) host.dataset.productDialog = surface;
  }
  await show();
  host.querySelector<HTMLElement>(
    '[data-feedback-message]'
  )!.dataset.exposureId = 'visible';
  put
    .mockResolvedValueOnce({ feedback: like })
    .mockResolvedValueOnce({ feedback: dislike })
    .mockResolvedValueOnce({ feedback: { ...none, revision: 3 } });
  expect(pressed()).toEqual([false, false]);
  await click(0);
  expect(pressed()).toEqual([true, false]);
  expect(button(0).getAttribute('aria-label')).toMatch(/undo_like$/);
  expect(button(0).querySelector('svg')?.getAttribute('fill')).toBe(
    'currentColor'
  );
  await click(1);
  expect(pressed()).toEqual([false, true]);
  await click(1);
  expect(pressed()).toEqual([false, false]);
  expect(toast.success).toHaveBeenCalledTimes(2);
  expect(toast.error).not.toHaveBeenCalled();
  expect(capture).toHaveBeenCalledTimes(3);
  expect(put).toHaveBeenCalledTimes(3);
  expect(
    new Set(put.mock.calls.map(([, body]) => body.operation_id)).size
  ).toBe(3);
  for (const [index, [url, body, config]] of put.mock.calls.entries()) {
    expect(url).toBe('/namespaces/ns/conversations/chat/messages/a/feedback');
    expect(config).toMatchObject({
      mute: true,
      params: { expected_revision: index },
      posthogEventId: `event-${index + 1}`,
      headers: {
        'X-Client-Version': '41f6ac210',
        'X-PostHog-Exposure-Id': 'visible',
      },
    });
    expect(capture.mock.calls[index][0]).toMatchObject({
      chat_id: 'chat',
      message_id: 'a',
      exposure_id: 'visible',
      operation_id: body.operation_id,
      page_id: width ? 'resource_detail_page' : 'chat_detail_page',
      ...(modal
        ? { dialog_id: surface }
        : { placement: width ? 'copilot_panel' : 'page_main' }),
      button_id: `${surface}_${index ? 'dislike' : 'like'}_button`,
      previous_state: ['none', 'like', 'dislike'][index],
      target_state: body.state,
    });
    expect(JSON.stringify(capture.mock.calls[index])).not.toContain(
      'Private reply'
    );
  }
}

it('refreshes a reopened panel before accepting a vote on the previous revision', async () => {
  await show();
  expect(get).not.toHaveBeenCalled();
  await show([answer], false);
  let resolve!: (value: unknown) => void;
  get.mockReturnValueOnce(
    new Promise(done => {
      resolve = done;
    })
  );
  await show();
  await show();
  expect(get).toHaveBeenCalledTimes(1);
  expect(pressed()).toEqual([]);
  await act(async () => resolve(details(like)));
  expect(pressed()).toEqual([true, false]);
  expect(put).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
  put.mockResolvedValueOnce({ feedback: { ...none, revision: 2 } });
  await click(0);
  expect(put.mock.calls[0][1].state).toBe('none');
  expect(put.mock.calls[0][2]?.params.expected_revision).toBe(1);
});

it.each(['timeout', 'conflict'])(
  'still refreshes on reopen after a late %s receipt',
  async scenario => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => {
      release = resolve;
    });
    if (scenario === 'timeout') {
      put.mockRejectedValueOnce(timeout);
      get.mockReturnValueOnce(pending.then(() => details(like)));
    } else {
      put.mockImplementationOnce(async () => {
        await pending;
        throw { response: { status: 409, data: { feedback: like } } };
      });
    }
    await show();
    await click(0);
    await show([answer], false);
    await act(async () => release());

    get.mockResolvedValueOnce(details(dislike));
    await show();
    expect(pressed()).toEqual([false, true]);
    put.mockResolvedValueOnce({ feedback: { ...none, revision: 3 } });
    await click(1);
    expect(put.mock.calls[1][2]?.params.expected_revision).toBe(2);
    expect(toast.error).not.toHaveBeenCalled();
  }
);

it('retries a failed reopen even when an older write finishes afterwards', async () => {
  const finish = holdWrite();
  get.mockRejectedValueOnce(timeout).mockResolvedValueOnce(details(dislike));
  await show();
  await click(0);
  await show([answer], false);
  await show();
  await finish();
  expect(pressed()).toEqual([]);

  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(pressed()).toEqual([false, true]);
  expect(put).toHaveBeenCalledTimes(1);
});

it('discards an earlier refresh and retries a failed reopen when online', async () => {
  let resolve!: (value: unknown) => void;
  get
    .mockReturnValueOnce(
      new Promise(done => {
        resolve = done;
      })
    )
    .mockRejectedValueOnce(timeout)
    .mockResolvedValueOnce(details(none));
  await show();
  await show([answer], false);
  await show();
  await show([answer], false);
  await show();
  await act(async () => resolve(details(like)));
  expect(pressed()).toEqual([]);
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(pressed()).toEqual([false, false]);
  expect(get).toHaveBeenCalledTimes(3);
  expect(put).not.toHaveBeenCalled();
  expect(capture).not.toHaveBeenCalled();
});

it('serializes rapid switches and rolls back a rejected undo to the last receipt', async () => {
  const finish = holdWrite();
  put
    .mockResolvedValueOnce({ feedback: dislike })
    .mockRejectedValueOnce({ response: { status: 400 } });
  await show();
  await click(0);
  await click(1);
  await click(1);
  expect(put).toHaveBeenCalledTimes(1);
  expect(pressed()).toEqual([false, false]);
  await finish();
  expect(pressed()).toEqual([false, true]);
  expect(put.mock.calls.map(([, , config]) => config?.posthogEventId)).toEqual([
    'event-1',
    'event-2',
    'event-3',
  ]);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledTimes(1);
});

it('waits for a late commit after a stale first timeout read without replaying the write', async () => {
  jest.useFakeTimers();
  put.mockRejectedValueOnce(timeout);
  get.mockResolvedValueOnce(details(none)).mockResolvedValueOnce(details(like));
  await show();
  await click(0);
  expect(pressed()).toEqual([true, false]);
  expect(toast.success).not.toHaveBeenCalled();
  await advance(1000);
  expect(put).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledTimes(2);
  expect(toast.success).toHaveBeenCalledTimes(1);
  expect(toast.error).not.toHaveBeenCalled();
});

it('does not block a later cancellation behind read backoff', async () => {
  jest.useFakeTimers();
  put
    .mockRejectedValueOnce(timeout)
    .mockResolvedValueOnce({ feedback: { ...none, revision: 1 } });
  get.mockResolvedValue(details(none));
  await show();
  await click(0);
  await click(0);
  await advance(10000);
  expect(put.mock.calls.map(([, body]) => body.state)).toEqual([
    'like',
    'none',
  ]);
  expect(get).toHaveBeenCalledTimes(1);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

it('reconciles on reconnect without another click, write or success notice', async () => {
  jest.useFakeTimers();
  put.mockRejectedValueOnce(timeout);
  get.mockResolvedValue(details(none));
  await show();
  await click(0);
  await advance(9100);
  expect(pressed()).toEqual([false, false]);
  get.mockResolvedValueOnce(details(like));
  await act(async () => {
    window.dispatchEvent(new Event('online'));
  });
  expect(pressed()).toEqual([true, false]);
  expect(put).toHaveBeenCalledTimes(1);
  expect(capture).toHaveBeenCalledTimes(1);
  expect(toast.success).not.toHaveBeenCalled();
});

it('uses the server conflict state and ignores later stale snapshots', async () => {
  put.mockRejectedValueOnce({
    response: { status: 409, data: { feedback: dislike } },
  });
  await show();
  await click(0);
  await show([{ ...answer, feedback: like }]);
  expect(pressed()).toEqual([false, true]);
  expect(put).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledTimes(1);
});

it('hides actions in selection mode and batches cached and streamed rows without feedback', async () => {
  const rows = Array.from({ length: 51 }, (_, index) => [
    {
      ...answer,
      id: 'q' + index,
      message: { role: OpenAIMessageRole.USER, content: 'Question' },
    },
    {
      ...answer,
      id: 'a' + index,
      details_loaded: true,
      feedback: undefined,
      localRevision: index === 50 ? 2 : undefined,
    },
  ]).flat();
  get.mockResolvedValue({ mapping: { a50: { feedback: like } } });
  await show(rows, false);
  expect(pressed()).toEqual([]);
  expect(get).not.toHaveBeenCalled();
  await show(rows);
  await show([...rows]);
  expect(
    get.mock.calls.map(([, config]) => config?.params.ids.split(',').length)
  ).toEqual([50, 1]);
  expect(pressed()).toEqual([true, false]);
  expect(capture).not.toHaveBeenCalled();
});

it('isolates answer versions and dismisses notices on a branch change', async () => {
  const finish = holdWrite();
  await show();
  await click(0);
  await show([{ ...answer, id: 'b', feedback: dislike }]);
  await finish();
  expect(pressed()).toEqual([false, true]);
  expect(toast.success).not.toHaveBeenCalled();
  await show();
  expect(pressed()).toEqual([true, false]);
});

it('does not dispatch queued writes after switching accounts', async () => {
  const finish = holdWrite();
  await show();
  await click(0);
  await click(1);
  localStorage.setItem('uid', 'other');
  expect(put.mock.calls[0][2]?.traceScopeValid?.()).toBe(false);
  await show();
  await finish();
  expect(put).toHaveBeenCalledTimes(1);
  expect(pressed()).toEqual([false, false]);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

it.each([403, 404])(
  'revokes controls on %i without reviving them from stale data',
  async status => {
    put.mockRejectedValueOnce({ response: { status } });
    await show();
    await click(0);
    await show();
    expect(pressed()).toEqual([]);
    expect(unavailable).toHaveBeenCalledTimes(status === 403 ? 1 : 0);
  }
);

it('requires a private provider even for a known answer ID', async () => {
  await act(async () => root.render(<AnswerFeedbackButtons messageId="a" />));
  expect(pressed()).toEqual([]);
  expect(get).not.toHaveBeenCalled();
});
