import type { Call } from '../chats/case';
import type { Browser } from './browser';
import { needed, text } from './fields';

const SHOP_LOGIN = 'login-7';
const NEW_LOGIN = 'login-9';

export const createVault = (browser: Browser) => (args: Call['args']) => {
  switch (text(args, 'action')) {
    case 'logins':
      return `${SHOP_LOGIN}: Shop, owner@example.test, shop.example.test, no one-time codes`;
    case 'save_login': {
      const name = needed(args, 'name');

      needed(args, 'username');
      browser.fill(needed(args, 'node'), 'a new password');

      return `Saved the login "${name}" (${NEW_LOGIN}) and filled the new password.`;
    }
    default: {
      if (![SHOP_LOGIN, NEW_LOGIN].includes(needed(args, 'login'))) {
        throw new Error('No such login.');
      }

      const field = needed(args, 'field');

      browser.fill(needed(args, 'node'), field);

      return `Filled the ${field} field.`;
    }
  }
};
