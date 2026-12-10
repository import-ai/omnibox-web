/** @jest-environment jsdom */

import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import WrapperPage from './WrapperPage';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'zh' },
  }),
}));
jest.mock('@/components/toggle/LanguageToggle', () => ({
  LanguageToggle: () => null,
}));
jest.mock('@/components/toggle/ThemeToggle', () => ({
  ThemeToggle: () => null,
}));
jest.mock('@/assets/logo.svg', () => 'logo.svg');

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe('WrapperPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  function render(node: ReactNode) {
    return act(async () => root.render(node));
  }

  it('shows the brand and centers content by default', async () => {
    await render(
      <WrapperPage useCard={false}>
        <p>content</p>
      </WrapperPage>
    );

    expect(container.textContent).toContain('login.product_name');
    expect(container.querySelector('img[alt="OmniBox Logo"]')).not.toBeNull();
    expect(container.querySelector('.justify-center')).not.toBeNull();
  });

  it('can hide the brand and align content to the top', async () => {
    await render(
      <WrapperPage useCard={false} showLogo={false} contentAlign="start">
        <p>content</p>
      </WrapperPage>
    );

    expect(container.textContent).toContain('content');
    expect(container.textContent).not.toContain('login.product_name');
    expect(container.querySelector('img[alt="OmniBox Logo"]')).toBeNull();
    expect(container.querySelector('.justify-start')).not.toBeNull();
    expect(container.querySelector('.justify-center')).toBeNull();
  });
});
