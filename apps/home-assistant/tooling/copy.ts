import { copyLocal, parseDestination, remoteCommands, sendRemote } from './copy-integration';

const destination = parseDestination(process.argv[2]);

if (destination.kind === 'local') {
  console.log(`Copied the integration to ${await copyLocal(destination.path)}.`);
} else {
  await sendRemote(remoteCommands(destination));

  console.log(
    `Copied the integration to ${destination.host}:${destination.path}/custom_components/visor.`,
  );
}

console.log('Restart Home Assistant to load it.');
