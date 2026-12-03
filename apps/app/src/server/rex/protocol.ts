import { REX_SHELL_FLAVOR } from '@visor/shared/rex/rex';

/** The control API revision this client was written for; Rex translates for older and newer. */
export const API_REVISION = 14;

export const CONTROL = { path: '/api/control', subprotocol: 'rex.control.v1' } as const;

export const DATA = {
  path: '/api/data',
  subprotocol: 'rex.data.terminal.v1',
  ref: 'terminal',
  hello: 0x01,
  welcome: 0x81,
  reject: 0x82,
  /** A ticket from `data.connect`, 16 bytes in unpadded base64url, after the hello's kind byte. */
  ticketBytes: 16,
  welcomeBytes: 32,
  /** Where the welcome carries the nonce Rex marks its own messages with, little-endian. */
  nonceOffset: 24,
} as const;

export const CLIENT = { kind: 'app', platform: 'other', name: 'Visor', version: '1' } as const;

export const TERMINAL = {
  creator: 'com.superlogical.terminal',
  shell: REX_SHELL_FLAVOR,
  process: 'com.superlogical.terminal.process',
  title: 'com.superlogical.terminal.title',
  size: 'com.superlogical.terminal.size',
  format: 'com.superlogical.terminal.format',
  blobRead: 'com.superlogical.terminal.blob_read',
  programStatus: 'com.superlogical.terminal.program_status',
  write: 'com.superlogical.terminal.write',
  resize: 'com.superlogical.terminal.resize',
} as const;
