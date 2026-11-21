const HELLO = 0x01;
const WELCOME = 0x81;
const REJECT = 0x82;
const WELCOME_BYTES = 32;

/** A ticket from `data.connect`, 16 bytes in unpadded base64url. */
const ticketBytes = (ticket: string) => Uint8Array.from(Buffer.from(ticket, 'base64url'));

type DataHandlers = {
  /** The stream started; Rex marks its own messages in it with this nonce. */
  welcome: (nonce: bigint) => void;
  bytes: (bytes: Uint8Array) => void;
  /** It ended, was refused, or dropped. */
  closed: () => void;
};

/** A read-only stream of one block's output from Rex's data endpoint. */
export const openData = (socket: string, ticket: string, handlers: DataHandlers) => {
  const ws = new WebSocket(`ws+unix://${socket}:/api/data`, ['rex.data.terminal.v1']);
  let welcomed = false;

  ws.binaryType = 'arraybuffer';
  ws.addEventListener('open', () => {
    const hello = new Uint8Array(17);

    hello[0] = HELLO;
    hello.set(ticketBytes(ticket), 1);
    ws.send(hello);
  });
  ws.addEventListener('message', (event) => {
    if (!(event.data instanceof ArrayBuffer)) return;

    const bytes = new Uint8Array(event.data);

    if (welcomed) return handlers.bytes(bytes);

    if (bytes[0] === REJECT || bytes[0] !== WELCOME || bytes.length !== WELCOME_BYTES)
      return ws.close();

    welcomed = true;
    handlers.welcome(new DataView(event.data).getBigUint64(24, true));
  });
  ws.addEventListener('close', handlers.closed);

  // 1000 ends the stream on Rex's side too, rather than keeping it for a resume.
  return () => ws.close(1000);
};
