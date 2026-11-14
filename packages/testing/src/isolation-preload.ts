import { guardIsolation } from './isolation';

// For a process with no test of its own to fail, like the demo the end-to-end tests start: one
// touch of a real CLI, config or host stops it, so every test against it fails with the reason.
guardIsolation((message) => {
  console.error(message);
  process.exit(70);
});
