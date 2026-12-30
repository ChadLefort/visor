import { useModule } from '../useModule';

const loadViews = () => import('./views');

export const useCameraViews = (wanted: boolean) => useModule(loadViews, wanted);
