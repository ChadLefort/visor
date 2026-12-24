export const SHARING_WORDS = {
  ownCertificate: "Named by your own certificate in the profile's credentials/tls directory.",
  authority: {
    changed:
      "The linked group's certificates now come from {holder}, as {fingerprint} in place of {previous}.",
    check:
      'Take them only if this matches what {holder} shows in its own Settings. Phones and Macs that trusted the old ones need their old profile removed and setting up again.',
    take: 'Take the new certificates',
  },
} as const;
