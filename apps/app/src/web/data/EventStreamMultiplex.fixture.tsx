import { openEventSource } from '@visor/ui/streams/event-source';
import type { StreamSource } from '@visor/ui/streams/event-source';

declare global {
  interface Window {
    openStreams: (paths: string[]) => Promise<number>;
    closeStream: (index: number) => void;
    receivedEvents: () => Record<string, string[]>;
    streamStates: () => number[];
    fetchFile: (path: string) => Promise<{ status: number; body: unknown }>;
  }
}

const sources: StreamSource[] = [];
const received: Record<string, string[]> = {};

window.openStreams = async (paths: string[]) => {
  const ready = paths.map(
    (path) =>
      new Promise<void>((resolve, reject) => {
        const source = openEventSource(path, { withCredentials: true });

        sources.push(source);
        received[path] = [];
        source.addEventListener('open', () => resolve());
        source.addEventListener('ping', (event) => {
          received[path]?.push(`ping:${String(event.data)}`);
        });
        source.addEventListener('update', (event) => {
          received[path]?.push(String(event.data));
        });
        source.addEventListener('error', () => {
          reject(new Error(`Stream failed: ${path}`));
        });
      }),
  );

  await Promise.all(ready);

  return sources.length;
};

window.closeStream = (index: number) => {
  sources[index]?.close();
};

window.receivedEvents = () => received;

window.streamStates = () => sources.map((source) => source.readyState);

window.fetchFile = async (path: string) => {
  const response = await fetch(`/api/code/file?path=${encodeURIComponent(path)}`);

  return { status: response.status, body: await response.json() };
};

const root = document.querySelector('#root');

if (root) {
  root.textContent = 'ready';
}
