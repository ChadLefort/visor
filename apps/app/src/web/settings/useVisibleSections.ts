import { IMAGE_LOGIN } from '@visor/shared/setup';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';
import { useModelLogins } from '@/web/settings/model-logins/api';
import { useMacPermissions } from '@/web/settings/permissions/permissions';
import { useCanChangeWindowLook } from '@/web/window-look/useWindowLook';

import { useBackground } from './background';
import { visibleSections } from './sections';

/**
 * The sections this page offers: the window's look only in the Mac app, running in the background
 * only on this computer's page where its backend offers it, and image generation where the build
 * has its sign-in.
 */
export const useVisibleSections = () => {
  const windowLook = useCanChangeWindowLook();
  const thisComputer = Boolean(useDesktopRestart());
  const background = useBackground().data?.available === true;
  const permissions = Boolean(useMacPermissions());
  const logins = useModelLogins().data;

  return visibleSections({
    windowLook,
    background: thisComputer && background,
    permissions,
    imageGeneration: Boolean(logins?.providers.some(({ id }) => id === IMAGE_LOGIN)),
  });
};
