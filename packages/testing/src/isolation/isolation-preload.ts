import { guardIsolation } from './isolation';

guardIsolation((message) => {
  console.error(message);
  process.exit(70);
});
