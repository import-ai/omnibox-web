import { h5PayMethodStates } from './h5PayMethods';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';
const IPHONE_WECHAT = `${IPHONE} MicroMessenger/8.0.50`;
const ANDROID =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile';

describe('h5PayMethodStates', () => {
  it('selects WeChat inside the WeChat browser and keeps Alipay on iOS', () => {
    expect(h5PayMethodStates(IPHONE_WECHAT, false)).toEqual({
      selected: 'wechat',
      methods: [
        { method: 'wechat', disabled: false, note: null },
        { method: 'alipay', disabled: false, note: null },
      ],
    });
  });

  it('disables WeChat outside WeChat and selects Alipay on iOS', () => {
    expect(h5PayMethodStates(IPHONE, false)).toEqual({
      selected: 'alipay',
      methods: [
        { method: 'wechat', disabled: true, note: 'browser' },
        { method: 'alipay', disabled: false, note: null },
      ],
    });
  });

  it('keeps Alipay available in a non-iOS browser', () => {
    expect(h5PayMethodStates(ANDROID, false)).toEqual({
      selected: 'alipay',
      methods: [
        { method: 'wechat', disabled: true, note: 'browser' },
        { method: 'alipay', disabled: false, note: null },
      ],
    });
  });

  it('keeps auto-renewal on WeChat and disables Alipay', () => {
    expect(h5PayMethodStates(IPHONE_WECHAT, true)).toEqual({
      selected: 'wechat',
      methods: [
        { method: 'wechat', disabled: false, note: null },
        { method: 'alipay', disabled: true, note: 'auto_renewal' },
      ],
    });
    expect(h5PayMethodStates(ANDROID, true).selected).toBe('wechat');
  });
});
