declare global {
  interface Window {
    __durableLocalLaunch?: { ready: Promise<void>; waited?: boolean };
  }
}

export const waitForLocalLaunch = async () => {
  if (typeof window === 'undefined' || window !== window.top) return;

  const launch = window.__durableLocalLaunch;

  if (!launch) return;

  launch.waited = true;
  await launch.ready;
};
