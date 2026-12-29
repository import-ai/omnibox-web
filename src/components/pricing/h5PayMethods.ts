export type H5PayMethod = 'wechat' | 'alipay';

export type H5PayMethodNote = 'browser' | 'auto_renewal';

export interface H5PayMethodState {
  method: H5PayMethod;
  disabled: boolean;
  note: H5PayMethodNote | null;
}

/**
 * WeChat Pay outside the WeChat browser follows the product-page mobile
 * selector. Alipay follows the checkout page: non-renewal orders use the
 * Alipay H5 url in any browser, and auto-renewal stays on WeChat.
 */
export function h5PayMethodStates(
  userAgent: string,
  autoRenewal: boolean
): { methods: H5PayMethodState[]; selected: H5PayMethod | null } {
  const isWeChat = /micromessenger/i.test(userAgent);
  const wechatDisabled = !isWeChat && !autoRenewal;
  const alipayDisabled = autoRenewal;

  let selected: H5PayMethod | null = null;
  if (!wechatDisabled && (autoRenewal || isWeChat)) selected = 'wechat';
  else if (!alipayDisabled) selected = 'alipay';

  return {
    methods: [
      {
        method: 'wechat',
        disabled: wechatDisabled,
        note: wechatDisabled ? 'browser' : null,
      },
      {
        method: 'alipay',
        disabled: alipayDisabled,
        note: alipayDisabled ? 'auto_renewal' : null,
      },
    ],
    selected,
  };
}
