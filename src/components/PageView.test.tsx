/** @jest-environment jsdom */
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

import { currentProductPage } from '@/lib/pageViews';

import PageView from './PageView';

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: '/n1/chat/c1', search: '' }),
  useParams: () => ({}),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it('knows the page before the effects of its content run', () => {
  window.history.replaceState({}, '', '/n1/chat/c1');
  const seen = jest.fn();
  function Content() {
    useEffect(() => seen(currentProductPage()), []);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() =>
    root.render(
      <PageView page="chat_detail_page">
        <Content />
      </PageView>
    )
  );
  expect(seen).toHaveBeenCalledWith('chat_detail_page');
  act(() => root.unmount());
});
