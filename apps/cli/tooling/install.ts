import { manageCliLink } from './cli-link';

try {
  console.log(await manageCliLink(process.argv.slice(2)));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
