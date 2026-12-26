// oxlint-disable-next-line visor/comments -- recorded from wsl.exe 2.4.11.0 on Windows 11 build 22631
/** What Windows' own wsl.exe printed, byte for byte. */
export const RECORDED = {
  list: {
    exitCode: 0,
    stdout: Buffer.from(
      'ICBOQU1FICAgICAgICAgICAgU1RBVEUgICAgICAgICAgIFZFUlNJT04NCiogVWJ1bnR1LTI0LjA0ICAgIFN0b3BwZWQgICAgICAgICAyDQogIFVidW50dSAgICAgICAgICBTdG9wcGVkICAgICAgICAgMg0K',
      'base64',
    ),
  },
  listInUtf16: {
    exitCode: 0,
    stdout: Buffer.from(
      'IAAgAE4AQQBNAEUAIAAgACAAIAAgACAAIAAgACAAIAAgACAAUwBUAEEAVABFACAAIAAgACAAIAAgACAAIAAgACAAIABWAEUAUgBTAEkATwBOAA0ACgAqACAAVQBiAHUAbgB0AHUALQAyADQALgAwADQAIAAgACAAIABTAHQAbwBwAHAAZQBkACAAIAAgACAAIAAgACAAIAAgADIADQAKACAAIABVAGIAdQBuAHQAdQAgACAAIAAgACAAIAAgACAAIAAgAFMAdABvAHAAcABlAGQAIAAgACAAIAAgACAAIAAgACAAMgANAAoA',
      'base64',
    ),
  },
  version: {
    exitCode: 0,
    stdout: Buffer.from(
      'V1NMIHZlcnNpb246IDIuNC4xMS4wDQpLZXJuZWwgdmVyc2lvbjogNS4xNS4xNjcuNC0xDQpXU0xnIHZlcnNpb246IDEuMC42NQ0KTVNSREMgdmVyc2lvbjogMS4yLjU3MTYNCkRpcmVjdDNEIHZlcnNpb246IDEuNjExLjEtODE1Mjg1MTENCkRYQ29yZSB2ZXJzaW9uOiAxMC4wLjI2MTAwLjEtMjQwMzMxLTE0MzUuZ2UtcmVsZWFzZQ0KV2luZG93cyB2ZXJzaW9uOiAxMC4wLjIyNjMxLjYxOTkNCg==',
      'base64',
    ),
  },
  noSuchDistro: {
    exitCode: -1,
    stdout: Buffer.from(
      'VGhlcmUgaXMgbm8gZGlzdHJpYnV0aW9uIHdpdGggdGhlIHN1cHBsaWVkIG5hbWUuDQpFcnJvciBjb2RlOiBXc2wvU2VydmljZS9XU0xfRV9ESVNUUk9fTk9UX0ZPVU5EDQo=',
      'base64',
    ),
  },
};
