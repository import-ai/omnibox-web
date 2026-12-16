import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const config = readFileSync('nginx.conf.template', 'utf8');
const notFoundPage = readFileSync('404.html', 'utf8');

function patterns(pattern: RegExp) {
  return [...config.matchAll(pattern)].map(match => new RegExp(match[1], 'i'));
}

const spaRoutes = patterns(/"~\*(\^.*\$)" 1;/g);
const seoRoutes = patterns(/location ~\* "(\^.*\$)"/g);

describe('nginx routes', () => {
  it('whitelists every non-root browser entry route', () => {
    const routes = [
      '/welcome',
      '/captcha',
      '/oauth/authorize',
      '/agent/authorize',
      '/user/login',
      '/user/auth/confirm',
      '/user/auth/miniprogram',
      '/user/auth/login-link',
      '/user/reminder/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      '/user/auth/wechat-oa/complete',
      '/user/auth/confirm/google',
      '/user/sign-up',
      '/user/verify-otp',
      '/user/accept-invite',
      '/user/account/delete/confirm',
      '/invite/confirm',
      '/invite/Ab3xYz/Cd4pQr',
      '/Ab3xYz',
      '/Ab3xYz/invite-referral',
      '/Ab3xYz/0123456789AbCdEf',
      '/Ab3xYz/0123456789AbCdEf/edit',
      '/Ab3xYz/chat',
      '/Ab3xYz/chat/conversations',
      '/Ab3xYz/chat/550e8400-e29b-41d4-a716-446655440000',
      '/s/Ab3xYz90Qw',
      '/s/Ab3xYz90Qw/0123456789AbCdEf',
      '/s/Ab3xYz90Qw/chat',
      '/s/Ab3xYz90Qw/chat/550e8400-e29b-41d4-a716-446655440000',
    ];

    expect(
      routes
        .flatMap(route => [route, `${route}/`])
        .filter(route => !spaRoutes.some(pattern => pattern.test(route)))
    ).toEqual([]);
    expect(spaRoutes.some(pattern => pattern.test('/User/Login/'))).toBe(true);
  });

  it('sends trailing-slash SEO paths upstream', () => {
    expect(seoRoutes.some(pattern => pattern.test('/S/Ab3xYz90Qw/'))).toBe(
      true
    );
    expect(
      seoRoutes.some(pattern => pattern.test('/Ab3xYz/0123456789AbCdEf/'))
    ).toBe(true);
  });

  it('rejects unknown URL shapes', () => {
    expect(
      spaRoutes.some(pattern => pattern.test('/not-a-browser-route'))
    ).toBe(false);
    expect(config).toContain('error_page 404 /404.html;');
    expect(config).toContain('location = /404.html');
    expect(notFoundPage).toContain('/images/deleteIcon.png');
    expect(notFoundPage).toContain('href="/"');
    expect(notFoundPage).toContain("localStorage.getItem('i18nextLng')");
    expect(notFoundPage).toContain('404 页面未找到');
  });

  it('redacts onboarding credentials from access logs', () => {
    expect(config).toMatch(/"uri":"\$log_uri",/);
    expect(config).toMatch(/"referer":"\$log_referer",/);

    const mapBlock = (name: string) =>
      config.split(`map ${name} {`)[1]?.split('}')[0] ?? '';
    const uriMap = mapBlock('$request_uri $log_uri');
    const redactedPaths = [
      '/user/auth/wechat-oa/complete',
      '/user/login',
      '/user/sign-up',
      '/user/verify-otp',
      '/api/v1/wechat-oa/onboarding/authorize',
      '/api/v1/wechat/js-sdk/signature',
    ];
    for (const path of redactedPaths) {
      expect(uriMap).toContain(`~^${path} $uri;`);
    }
    expect(uriMap).toContain('default $request_uri;');
    // The reminder page and detail API carry their capability in the path, so
    // the whole segment is replaced; the login link drops the redirect query.
    expect(uriMap).toContain('~^/user/auth/login-link $uri;');
    expect(uriMap).toContain('~^/user/reminder/ "/user/reminder/[redacted]";');
    expect(uriMap).toContain(
      '~^/api/v1/wechat-oa/reminders/deliveries/ "/api/v1/wechat-oa/reminders/deliveries/[redacted]";'
    );
    const refererMap = mapBlock('$http_referer $log_referer');
    expect(refererMap).toContain(
      '~/user/auth/wechat-oa/complete "[redacted]";'
    );
    expect(refererMap).toContain(
      '~*%2fuser%2fauth%2fwechat-oa%2fcomplete "[redacted]";'
    );
    expect(refererMap).toContain('~*handoff%3d "[redacted]";');
    expect(refererMap).toContain(
      '~*/user/reminder/[A-Za-z0-9_-]+ "[redacted]";'
    );
    expect(refererMap).toContain('~*%2fuser%2freminder%2f "[redacted]";');
    expect(refererMap).toContain(
      '~*/api/v1/wechat-oa/reminders/deliveries/ "[redacted]";'
    );

    // A login/sign-up URL percent-encodes the completion redirect in its
    // Referer; the literal pattern does not match it.
    const refererPatterns = [
      ...refererMap.matchAll(/~[*]?(\S+) "\[redacted\]";/g),
    ].map(match => new RegExp(match[1], 'i'));
    const encodedReferer =
      'https://www.omnibox.pro/user/login?redirect=' +
      '%2Fuser%2Fauth%2Fwechat-oa%2Fcomplete%3Fhandoff%3Dcode-1%26mp%3D1%26lng%3Dzh-CN';
    expect(refererPatterns.some(pattern => pattern.test(encodedReferer))).toBe(
      true
    );

    const token = 'a'.repeat(32);
    const reminderReferers = [
      `https://www.omnibox.pro/user/reminder/${token}`,
      `https://www.omnibox.pro/user/auth/login-link?redirect=%2Fuser%2Freminder%2F${token}`,
      `https://www.omnibox.pro/api/v1/wechat-oa/reminders/deliveries/${token}`,
    ];
    for (const referer of reminderReferers) {
      expect(refererPatterns.some(pattern => pattern.test(referer))).toBe(true);
    }
  });

  it('falls back to the browser language when storage is unavailable', () => {
    const script = notFoundPage.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    const elements = {
      title: { textContent: '' },
      description: { textContent: '' },
      home: { textContent: '' },
    };
    const document = {
      documentElement: { lang: 'en' },
      title: '',
      getElementById: (id: string) => elements[id as keyof typeof elements],
    };

    runInNewContext(script!, {
      document,
      navigator: { language: 'zh-CN' },
      localStorage: {
        getItem: () => {
          throw new Error('Storage unavailable');
        },
      },
    });

    expect(document.documentElement.lang).toBe('zh-CN');
    expect(elements.title.textContent).toBe('404 页面未找到');
  });
});
