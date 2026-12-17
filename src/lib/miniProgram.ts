/** WeChat's mini program web-view, where wx.closeWindow is not available. */
export function isMiniProgramEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const environment = (window as unknown as { __wxjs_environment?: unknown })
    .__wxjs_environment;
  if (environment === 'miniprogram') return true;
  return /miniProgram/i.test(navigator.userAgent);
}

// SPA navigation can remove the launch query before the WeChat bridge is ready.
let launchedFromMiniProgram = false;

function hasLaunchMarker() {
  return (
    new URLSearchParams(window.location.search).get('from') === 'wechat-mp'
  );
}

export function captureMiniProgramLaunch() {
  launchedFromMiniProgram = hasLaunchMarker();
}

export function isMiniProgramResource() {
  if (isMiniProgramEnvironment()) return true;
  if (typeof window === 'undefined') return false;
  // On a direct share launch the bridge may arrive after the editor mounts.
  return (
    /MicroMessenger/i.test(navigator.userAgent) &&
    (launchedFromMiniProgram || hasLaunchMarker())
  );
}
