/** @jest-environment jsdom */
import { resolveProductButton } from './productButtons';
import { resourceEntryClick } from './webExposures';

jest.mock('posthog-js', () => ({ getPageViewId: () => 'view' }));
jest.mock('./pageViews', () => ({
  currentProductPage: () => 'invite_referral_page',
  pageNames: { invite_referral_page: '邀请有礼' },
}));

test('only the personal section and the guided menu item carry the guide ID', () => {
  const control = document.createElement('button');
  control.setAttribute('data-sidebar', 'sidebar');
  const resolve = (space_type: string) =>
    resolveProductButton(
      'sidebar_section_open',
      { space_type, guide_id: 'guide' },
      control
    );
  expect(resolve('private')).toMatchObject({
    button_id: 'sidebar_section_menu_button',
    space_type: 'private',
    guide_id: 'guide',
  });
  expect(resolve('teamspace')).not.toHaveProperty('guide_id');
  Object.assign(control.dataset, {
    businessEntry: 'upload_file',
    businessPlacement: 'root_menu',
    guideId: 'guide',
  });
  expect(resourceEntryClick(control)).toMatchObject({
    entry: 'upload_file',
    placement: 'root_menu',
    guide_id: 'guide',
  });
  delete control.dataset.guideId;
  expect(resourceEntryClick(control)).not.toHaveProperty('guide_id');
});
