/** @jest-environment jsdom */
import { captureMiniProgramLaunch, isMiniProgramResource } from './miniProgram';

it('keeps the WeChat launch marker across navigation before the bridge is ready', () => {
  const ua = jest
    .spyOn(navigator, 'userAgent', 'get')
    .mockReturnValue('MicroMessenger');
  const initialUrl = location.href;
  try {
    history.replaceState(null, '', '/?from=wechat-mp');
    captureMiniProgramLaunch();
    history.replaceState(null, '', '/namespace/resource');
    expect(isMiniProgramResource()).toBe(true);
  } finally {
    history.replaceState(null, '', initialUrl);
    captureMiniProgramLaunch();
    ua.mockRestore();
  }
});
