# Sharing, certificates and linking on the home network

How Visor shares itself on a home network without a reverse proxy: the network name, its own certificate authority, discovery, linking with a matching code and adding a phone. User docs: [Share on this network](../../apps/site/src/content/docs/docs/settings/instances.md#share-on-this-network).

## Where it lives

| Path                                       | Holds                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `apps/app/src/server/sharing/`             | The LAN HTTPS proxy and its Host and Origin policy, the runtime, the service |
| `apps/app/src/server/sharing/authority.ts` | The certificate authority and server certificates, in plain DER              |
| `apps/app/src/server/link/pairing.ts`      | Linking with a matching code                                                 |
| `apps/app/src/web/settings/instances/`     | Share on this network, Nearby, the code dialogs and Add a phone              |
| `packages/shared/src/sharing.ts`           | Wire schemas and the network name's rules                                    |

The backend owns the LAN listener. Dev servers, tests and the demo have none, so Settings says sharing is unavailable there.

## The network name

- The owner picks the part between `visor-` and `.local`. The `sharing` secrets row keeps it.
- Availability is a short mDNS lookup (`dns-sd -G v4`, or `avahi-resolve` on Linux). An answer from this machine doesn't count.
- A member the group knows by its `.local` address can't change its name, since members are known by address. One known by another address, like a reverse proxy's, can.

## Certificates

- `authority.ts` writes certificates with node's crypto and no library. The authority's name constraints permit only `.local` and private and loopback ranges.
- Server certificates last 397 days, under Apple's 825-day limit for a user-added authority, and are reissued when the name changes or a month before they end.
- **Server certificates name no IP addresses.** Bun's BoringSSL refuses an IP name under an authority with IP constraints, so anything reaching Visor by address can't check the name.
- **Never write over a `sharing-tls` row Visor can't parse.** A new authority would break every phone, keychain, frame and member that trusts the old one. Signing fails with `UnreadableCertificatesError`, which Settings shows.
- The owner's files in `credentials/tls` win when present, keeping reverse proxy and mkcert setups as they were.
- On macOS, Settings can trust the authority in the login keychain, never the system keychain, and turning sharing off removes it.

## Wall frames

- A frame's setup code carries the server certificate's SHA-256 and `ca`, the authority's (`frame/pairing.ts`).
- `GET /api/frame/authorities` is public. It lists the group's authority while linked, then this instance's own, and answers even while the owner's files serve, so a frame paired to those files learns the authority early.
- The app (`apps/frame/android`, `Trust.kt`) fetches the list at each start and every six hours over a connection it already trusts. It keeps a fetched list only when its setup code's `ca` is in it. It checks only the issuer and signature, with no dates or names, since it reaches Visor by address. So any certificate from the authority passes, a group member's included.

To move from the owner's files to Visor's own certificate without losing a frame paired to the files:

1. Update the frame to an app that trusts the authority, through Settings, Frame.
2. Wait until Settings, Frame shows it **trusts Visor's authority**.
3. If linked, wait until the frame has fetched the group's authority.
4. Move the files aside, keeping them, and restart sharing. Putting them back recovers the frame.

## Advertising and Nearby

- One publisher for `_visor._tcp` (`dns-sd -R`, or `avahi-publish`), beside the `_https._tcp` record. Its TXT carries the instance's `id`, `url`, `name`, look and `ca`.
- Every 30 seconds the service checks the LAN address and shares again when it changed.
- Nearby browses briefly, validates each TXT with Zod and caches for five seconds. Nothing from TXT is trusted; linking checks it again.

## Linking with a matching code

`LINK_PAIR_PATH` takes no key, so it's limited to 20 a minute, one pending request for three minutes, and refuses an instance that's already linked.

1. The initiator sends its address, name, authority and `sha256(nonceI)`, over TLS it doesn't verify yet.
2. The responder answers with its authority and `nonceR`. The initiator checks it against the advertised `ca` and pins it.
3. The initiator reveals `nonceI`, and the responder checks the commitment.
4. Both show six digits from `sha256("visor-link-1" | fp(responder CA) | fp(initiator CA) | nonceI | nonceR)`.
5. Once both owners confirm, the initiator sends an ordinary invite, pinned, and the responder joins only an invite from the instance whose code was checked.

The commitment stops a device in between from picking its authority or nonce after seeing the other's. Keys, invites and the group move only after both owners confirm. Members pin each other's authorities and trade them with the membership.

## One authority for a group

- The holder's member entry carries the group's authority as `holds`. The leader claims it while nobody holds it and keeps it after handing on the lead. If two claim it, the first by address keeps it.
- Every other member sharing with Visor's own certificate asks the holder at `LINK_CERTIFICATE_PATH` when it has no certificate from the group's authority, or one nearing its end. This runs on the 30-second sharing watch, retrying two minutes after a failure.
- The holder signs only the `.local` name in a member's `.local` address, or, for a member behind a reverse proxy, any `.local` name that isn't another member's address or its own.
- Phone setup, the advert's `ca` and **Trust on this Mac** use the authority behind the certificate this instance serves.

## Calls between instances

- Every call goes through one of four senders: `post` in `link/trade.ts`, `pairing.ts`, push forwarding and the instance status check.
- A `.local` address trusts the group's and members' authorities plus the system's. A public address trusts the system's only.
- Signed calls never follow a redirect. A 404 or a sign-in prompt means the other side may run an older Visor.
- To check every member: `bun run instances:check` from a checkout, or `visor durable instances` with the Mac app. It prints no keys.

## Add a phone

While sharing with its own certificates, the service runs plain HTTP on port 3140. It answers only `GET` at the network name or address, and only with a code from **Add a phone** that lasts ten minutes and binds to the first device that uses it:

- `/phone?code=`, the setup page for iPhone or Android
- `/phone/visor.mobileconfig`, an unsigned profile with the authority and a web clip
- `/phone/ca.der` and `/phone/ca.pem`, the authority

The iPhone page also offers `visor://pair?origin=...&ca=...&code=...&caUrl=...` for the native app, which keeps the downloaded certificate only when its hash matches `ca`. The code unlocks only public material; phones still sign in with the owner password.

## Known gaps

- The setup page is plain HTTP, so anyone who can tamper with home network traffic can swap the certificate it hands out.
- A publisher left by a dead backend keeps advertising until Visor shares again, which first stops stale `dns-sd` and `avahi-publish` publishers.
- If the holder leaves, the leader holds a new authority and every phone and Mac needs setting up again.
- A `.local` member serving the owner's own certificate files is trusted only if the system's authorities vouch for it, which Bun's don't for mkcert. Link such a member at its reverse proxy's address.
- The holder can't tell which `.local` name a member behind a reverse proxy really uses, so it can get a certificate for another member's name unless that member is linked at it. Only a linked instance can ask.
- An invite code to a `.local` leader works only if the joiner already trusts its certificate. Link by matching code instead.
- Home Assistant pins the certificate's fingerprint, so it needs setting up again after each yearly reissue.
- A frame trusts the authorities it fetched last. One that hasn't fetched since the instance linked needs pairing again when the instance moves to the group's certificate.
