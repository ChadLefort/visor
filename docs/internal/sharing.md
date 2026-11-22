# Sharing, certificates and linking on the home network

How Visor shares itself on a home network without a reverse proxy: the network name, its own certificate authority, discovery, linking with a matching code and setting up a phone. The user docs are [Share on this network](../../apps/site/src/content/docs/docs/settings/instances.md#share-on-this-network).

## Where it lives

| Path                                       | Holds                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------------------ |
| `apps/app/src/server/sharing/`             | The LAN HTTPS proxy, its Host and Origin policy, the runtime and the certificate DER |
| `apps/app/src/server/sharing/authority.ts` | Making a certificate authority and the server certificates it issues, in plain DER   |
| `apps/app/src/server/sharing/`             | The service Settings talks to: name, certificates, advertising, Nearby, phone setup  |
| `apps/app/src/server/link/pairing.ts`      | Linking with a matching code                                                         |
| `apps/app/src/web/settings/instances/`     | Share on this network, Nearby, the code dialogs and Add a phone                      |
| `packages/shared/src/sharing.ts`           | The wire schemas and the network name's rules                                        |

The backend owns the LAN listener (`createSharingRuntime`). `runtime.server.ts` hands the service a `SharingControl` over it. Development servers, tests and the demo have none, so Settings says sharing is unavailable there.

## The network name

The network name is a short name the owner picks, between `visor-` and `.local`. The `sharing` secrets row keeps it, with whether sharing is on, the owner's own address and the phone count. It starts from the instance name. Availability is a short mDNS lookup (`dns-sd -G v4` on macOS, `avahi-resolve` on Linux). An answer from this machine's own address doesn't count. A linked instance the group knows by its `.local` address can't change its name or own address, since members are known by their address. One the group knows by another address, like a reverse proxy's, can, and its advert and certificate follow.

## Certificates

`authority.ts` writes certificates itself, with node's crypto for keys and signatures and no library. The authority is ECDSA P-256, ten years, `CA:TRUE, pathlen:0`, `keyCertSign` and `cRLSign`, and critical name constraints permitting only `local`, `.local` and the 10/8, 172.16/12, 192.168/16, 127/8, fc00::/7, fe80::/10 and ::1 ranges. Server certificates last 397 days, under Apple's limit of 825 for a user-added authority. They carry `serverAuth` and one DNS name, and are reissued when the name changes or a month before they end.

Server certificates name no IP addresses. Bun's TLS (BoringSSL) refuses a certificate naming an address under an authority with IP constraints ("unsupported name constraint type"), so what reaches Visor by address can't check the name. Home Assistant pins the certificate's fingerprint, which reissuing changes, so it needs setting up again once a year. The owner's own certificate files avoid this. The wall frame trusts the authority instead, as described below.

The authority and certificates live in the `sharing-tls` secrets row and never leave the backend. Visor never writes over a row it can't parse. Signing and serving fail with `UnreadableCertificatesError`, which Settings shows, and the view and frames read it as no authority. Making a new one would break every phone, keychain, frame and member that trusts the old one. A `sharing` row whose id doesn't parse gets a new id and keeps the owner's other choices. The owner's files in `credentials/tls` win when present, which keeps reverse proxy and mkcert setups as they were.

On macOS, Settings can add the authority to the login keychain with `security add-trusted-cert -r trustRoot -k login.keychain-db`, never the system keychain, and turning sharing off removes it.

## Wall frames

A frame's setup code carries the server certificate's SHA-256 and `ca`, the authority's SHA-256. While the instance is linked that's the group's authority (`frame/pairing.ts`). `GET /api/frame/authorities` is public and needs no cookie. It answers `frameAuthorities()`, which lists the group's authority while this instance is linked, then its own, made if there's none yet. On the holder they're the same one, so Cake hands out the group's authority even while its own files serve. Unlike `issuingAuthority`, it answers while the owner's certificate files serve, so a frame paired to those files learns the authority before Visor issues its own certificate.

The app (`apps/frame/android`, `Trust.kt`) fetches the list over a connection its pin or kept authorities already trust, at each start and every six hours. It keeps the list when the code's `ca` is in it, or any list for a frame paired before codes carried `ca`. It then trusts the pin, or any server certificate one of them signed. The check is the issuer's name and the signature, with no dates and no names, since the frame reaches Visor by address. So any certificate from the authority passes for Visor, a group member's included. Each native request names the authorities the app holds in `x-visor-frame-ca`, and Settings, Frame shows whether a frame trusts an authority Visor hands out or only its pin. The web version sends no build, so Settings shows nothing for it.

To switch an instance from the owner's files to its own certificate without losing a frame paired to those files:

1. Update the frame to an app that trusts the authority, through Settings, Frame.
2. Wait until Settings, Frame shows it **trusts Visor's authority**.
3. If the instance is linked, wait until the frame has fetched the group's authority, which Visor hands out while linked. The holder serves a certificate from it once the files go, and a member adopts one.
4. Move the files aside, keeping them, and restart sharing. Putting them back recovers the frame, which keeps its pin.

## Advertising and Nearby

Besides the `_https._tcp` record `dns-sd -P` publishes on macOS, the service runs one publisher for `_visor._tcp` (`dns-sd -R`, or `avahi-publish -s -H` on Linux, which also publishes the address and `_https._tcp`). Its TXT carries `v`, a random `id`, `url`, `name`, `color`, `icon` and `ca`, the authority's SHA-256. Every 30 seconds the service checks the LAN address, shares again when it changed, and brings the publishers in step.

Nearby browses for a moment (`dns-sd -B` then `-L`, or `avahi-browse -rpt`), validates each TXT with Zod, leaves out this instance's own `id` and caches the answer for five seconds. Nothing from TXT is trusted; linking checks it again.

## Linking with a matching code

`LINK_PAIR_PATH` takes no key, so it's rate limited to 20 a minute, holds one pending request at a time for three minutes and refuses an instance that's already linked. The steps:

1. The initiator sends its address, name, issuing authority and `sha256(nonceI)`, over TLS it doesn't verify yet. Nothing in it is secret.
2. The responder answers with its authority and `nonceR`. The initiator checks the authority against the advertised `ca` and pins it from here on.
3. The initiator reveals `nonceI`; the responder checks the commitment.
4. Both show `sha256("visor-link-1" | fp(responder CA) | fp(initiator CA) | nonceI | nonceR)` as six digits.
5. When the initiator's owner confirms, it makes an ordinary invite and sends it, pinned. When the responder's owner has confirmed too, the responder joins through `LINK_ACCEPT_PATH` with the initiator's authority pinned, but only an invite to the instance whose code was checked.

The commitment keeps a device in between from picking its own authority or nonce after seeing the other's. Keys, invites and the group move only after both owners confirm.

Linked instances pin each other. The link config keeps `cas` pinned while linking, and each member's entry carries the authority its certificate is from, which the group trades like the rest of the membership. Calls to other instances trust those authorities and the public roots, so members behind a reverse proxy work as before.

## One authority for a group

The holder's member entry carries the group's authority as `holds`, which the group trades like `ca`. The leader claims it in `notice` while nobody holds it, as when it starts the group, making its own authority if it has none, and keeps it after handing the lead on. Should two claim it, the first by address keeps it. The holder signs even while it serves the owner's own certificate files.

Every other member sharing with Visor's own certificate generates a key and asks the holder at `LINK_CERTIFICATE_PATH`, signed with its link key, whenever it has no certificate from the group's authority, one from another, or one nearing its end. That runs on the sharing watch, every 30 seconds, so a member that had its own authority moves over by itself. One the holder couldn't answer asks again two minutes later. The holder signs only the `.local` name in a member's `.local` address, or, for a member it reaches through a reverse proxy, any `.local` name that isn't another member's address or its own. The member checks the certificate is from the authority the group names, keeps it beside its own authority. It shares with it, and goes back to its own when it leaves or when it holds the group's authority itself.

Phone setup, the advert's `ca` and **Trust on this Mac** use the authority behind the certificate this instance serves. That's the group's once it has one.

## Calls between instances

Every call to another instance goes through one of four senders. `post` in `link/trade.ts` carries linking, chats, runs, todos, records, restarts and the browser extension's relay. The others are `pairing.ts`, push forwarding and the instance status check. Each goes to the member's address as the group knows it. For a public address the caller trusts the system's authorities. For a `.local` one it also trusts the group's authority, the authorities members say they use and those pinned on linking. Signed calls never follow a redirect. A certificate that doesn't check out says so. When the other instance answers a 404 or asks for the owner's sign-in, the caller says it may run an older Visor.

`backend-cli instances` asks the running backend over its control socket to check each member the same way. From a checkout it's `bun run instances:check`, and with the Mac app `visor durable instances`. It sends a `HEAD /` with the system's authorities, then with the group's or the pinned ones, and asks for the keyed `LINK_BACKEND_PATH` status, whose `build` and `sharing` an older instance leaves out. It prints no keys.

## Add a phone

The service runs a plain HTTP server on the LAN address, port 3140, while it shares with its own certificates. It answers only `GET` at the network name or address and four routes, all needing a code from **Add a phone** that lasts ten minutes and binds to the first device that uses it:

| Route                       | Gives                                                             |
| --------------------------- | ----------------------------------------------------------------- |
| `/phone?code=`              | The setup page, iPhone or Android by its user agent               |
| `/phone/visor.mobileconfig` | An unsigned profile with the authority and a home screen web clip |
| `/phone/ca.der`             | The authority's certificate, DER, saved as `visor-<name>.crt`     |
| `/phone/ca.pem`             | The same certificate as PEM                                       |

The iPhone page also offers `visor://pair?origin=<HTTPS origin>&ca=<SHA-256 of the DER, hex>&code=<code>&caUrl=<the /phone/ca.der address>` for the native app. The app downloads the certificate from `caUrl` and keeps it only when its hash matches `ca`. The page checks trust by loading the app icon from the HTTPS address, which the LAN proxy already allows across sites. Phones still sign in with the owner password. The code unlocks only public material.

## Known gaps

- Anyone who can tamper with traffic on the home network can swap the certificate the setup page hands out, since it's plain HTTP. The owner sees the instance's name on the profile, but nothing proves it.
- A publisher left by a backend that died keeps advertising until Visor shares again, so Nearby can list an instance that isn't there meanwhile. Sharing again first stops this user's stale `dns-sd` and `avahi-publish` publishers.
- If the holder leaves, the leader holds a new authority and every member moves to it, so phones and Macs need setting up again.
- A member the group reaches at a `.local` name with the owner's own certificate files is trusted by the others only when the system's authorities vouch for it, which Bun's built-in ones don't for mkcert or a hand-made authority. Link such a member at its reverse proxy's address.
- The holder can't tell which `.local` name a member reached through a reverse proxy really uses, so such a member can get a certificate for another member's network name, unless that member is linked at it. Only a linked instance, which already holds the group's keys, can ask.
- An invite code to a `.local` leader works only when the joining instance already trusts its certificate. Link a `.local` instance by code instead.
- Home Assistant pins a fingerprint that changes when the certificate is reissued.
- A frame trusts the authorities it fetched last. `frameAuthorities` hands out the group's as soon as the instance is linked, even while the owner's files serve, so a frame that fetched since then accepts the group's certificate when the instance moves to it or its files go. One that hasn't fetched since needs pairing again.
