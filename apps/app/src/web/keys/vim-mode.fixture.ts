import { preferences } from '~/web/preferences/store';

export const setVimMode = (vim: boolean) => preferences.setState({ vim });
