import { openDesktop } from './open-desktop';

if (process.platform !== 'darwin') {
  throw new Error('Desktop opening requires macOS.');
}

if (process.argv.length !== 2) {
  throw new Error('desktop:open takes no arguments.');
}

console.log(JSON.stringify(await openDesktop()));
