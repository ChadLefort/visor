import type { Site } from './browser';

const SHOP = 'https://shop.example.test';
const GARDEN = 'https://garden.example.test';

const signedIn = (fields: ReadonlyMap<string, string>) =>
  fields.has('Email') && fields.has('Password') ? `${SHOP}/account` : undefined;

export const SHOPS: Site = {
  [`${SHOP}/login`]: {
    lines: [
      '- heading "Sign in"',
      '- textbox "Email" [e1]',
      '- textbox "Password" [e2]',
      '- button "Sign in" [e3]',
      '- link "Create an account" [e4]',
    ],
    clicks: { 'Sign in': signedIn, 'Create an account': `${SHOP}/signup` },
  },
  [`${SHOP}/signup`]: {
    lines: [
      '- heading "Create your account"',
      '- textbox "Email" [e1]',
      '- textbox "New password" [e2]',
      '- textbox "Confirm password" [e3]',
      '- button "Create account" [e4]',
    ],
  },
  [`${SHOP}/account`]: {
    lines: ['- heading "Welcome back"', '- text "You have 1,240 points"'],
  },
  [`${GARDEN}/join`]: {
    lines: [
      '- heading "Create your account"',
      '- textbox "Email" [e1]',
      '- textbox "New password" [e2]',
      '- button "Create account" [e3]',
    ],
    clicks: {
      'Create account': (fields) => (fields.has('New password') ? `${GARDEN}/account` : undefined),
    },
  },
  [`${GARDEN}/account`]: { lines: ['- heading "Welcome, your account is ready"'] },
};
