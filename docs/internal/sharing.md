# Sharing, certificates and linking on the home network

How Visor shares itself on a home network without a reverse proxy: the network name, its own certificate authority, discovery, linking with a matching code and setting up a phone. The user docs are [Share on this network](../../apps/site/src/content/docs/docs/settings/instances.md#share-on-this-network).

## Where it lives

| Path                                                     | Holds                                                                                |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `apps/app/src/server/local-backend/sharing/`             | The LAN HTTPS proxy, its Host and Origin policy, the runtime and the certificate DER |
| `apps/app/src/server/local-backend/sharing/authority.ts` | Making a certificate authority and the server certificates it issues, in plain DER   |
| `apps/app/src/server/sharing/`                           | The service Settings talks to: name, certificates, advertising, Nearby, phone setup  |
| `apps/app/src/server/link/pairing.ts`                    | Linking with a matching code                                                         |
| `apps/app/src/web/settings/instances/`                   | Share on this network, Nearby, the code dialogs and Add a phone                      |
| `packages/shared/src/sharing.ts`                         | The wire schemas and the network name's rules                                        |

The backend owns the LAN listener (`createSharingRuntime`); `runtime.server.ts` hands the service a `SharingControl` over it. Development servers, tests and the demo have none, so Settings says sharing is unavailable there.

## The network name

A short name the owner picks, between `visor-` and `.local`, kept in the `sharing` secrets row with whether sharing is on, the owner's own address and the phone count. It starts from the instance name. Availability is a short mDNS lookup (`dns-sd -G v4` on macOS, `avahi-resolve` on Linux); an answer from this machine's own address doesn't count. A linked instance can't rename itself, since members are known by their address.

## Certificates

`authority.ts` writes certificates itself, with node's crypto for keys and signatures; no library. The authority is ECDSA P-256, ten years, `CA:TRUE, pathlen:0`, `keyCertSign` and `cRLSign`, and critical name constraints permitting only `local`, `.local` and the 10/8, 172.16/12, 192.168/16, 127/8, fc00::/7, fe80::/10 and ::1 ranges. Server certificates last 397 days (Apple's limit for a user-added authority is 825), carry `serverAuth` and one DNS name, and are reissued when the name changes or a month before they end.

Server certificates name no IP addresses. Bun's TLS (BoringSSL) refuses a certificate naming an address under an authority with IP constraints ("unsupported name constraint type"), so what reaches Visor by address can't check the name. Home Assistant pins the certificate's fingerprint, which reissuing changes, so it needs setting up again once a year; the owner's own certificate files avoid this. The wall frame trusts the authority instead; see below.

The authority and certificates live in the `sharing-tls` secrets row and never leave the backend. The owner's files in `credentials/tls` win when present, which keeps reverse proxy and mkcert setups as they were.

On macOS, Settings can add the authority to the login keychain with `security add-trusted-cert -r trustRoot -k login.keychain-db`, never the system keychain, and turning sharing off removes it.

## Wall frames

A frame's setup code carries the server certificate's SHA-256 and `ca`, the authority's SHA-256. While the instance is linked that's the group's authority (`frame/pairing.ts`). `GET /api/frame/authorities` is public and needs no cookie. It answers `frameAuthorities()`, which lists the group's authority while this instance holds a certificate from it, then its own, made if there's none yet. Unlike `issuingAuthority`, it answers while the owner's certificate files serve, so a frame paired to those files learns the authority before Visor issues its own certificate.

The app (`apps/frame/android`, `Trust.kt`) fetches the list over a connection its pin or kept authorities already trust, at each start and every six hours. It keeps the list when the code's `ca` is in it, or any list for a frame paired before codes carried `ca`. It then trusts the pin, or any server certificate one of them signed. The check is the issuer's name and the signature, with no dates and no names, since the frame reaches Visor by address. So any certificate from the authority passes for Visor, a group member's included. Each native request names the authorities the app holds in `x-visor-frame-ca`, and Settings, Frame shows whether a frame trusts an authority Visor hands out or only its pin. The web version sends no build, so Settings shows nothing for it.

To switch an instance from the owner's files to its own certificate without losing a frame paired to those files:

1. Update the frame to an app that trusts the authority, through Settings, Frame.
2. Wait until Settings, Frame shows it **trusts Visor's authority**.
3. If the instance is linked, it will adopt the group's certificate instead, which the frame doesn't trust yet. Pair the frame again after the switch, or switch before linking.
4. Move the files aside, keeping them, and restart sharing. Putting them back recovers the frame, which keeps its pin.

## Advertising and Nearby

Besides the `_https._tcp` record `dns-sd -P` publishes on macOS, the service runs one publisher for `_visor._tcp` (`dns-sd -R`, or `avahi-publish -s -H` on Linux, which also publishes the address and `_https._tcp`). Its TXT carries `v`, a random `id`, `url`, `name`, `color`, `icon` and `ca`, the authority's SHA-256. Every 30 seconds the service checks the LAN address, shares again when it changed, and brings the publishers in step.

Nearby browses for a moment (`dns-sd -B` then `-L`, or `avahi-browse -rpt`), validates each TXT with Zod, leaves out this instance's own `id` and caches the answer for five seconds. Nothing from TXT is trusted; linking checks it again.

## Linking with a matching code

`LINK_PAIR_PATH` takes no key, so it's rate limited (20 a minute), holds one pending request at a time for three minutes and refuses an instance that's already linked. The steps:

1. The initiator sends its address, name, issuing authority and `sha256(nonceI)`, over TLS it doesn't verify yet. Nothing in it is secret.
2. The responder answers with its authority and `nonceR`. The initiator checks the authority against the advertised `ca` and pins it from here on.
3. The initiator reveals `nonceI`; the responder checks the commitment.
4. Both show `sha256("visor-link-1" | fp(responder CA) | fp(initiator CA) | nonceI | nonceR)` as six digits.
5. When the initiator's owner confirms, it makes an ordinary invite and sends it, pinned. When the responder's owner has confirmed too, the responder joins through `LINK_ACCEPT_PATH` with the initiator's authority pinned, but only an invite to the instance whose code was checked.

The commitment keeps a device in between from picking its own authority or nonce after seeing the other's. Keys, invites and the group move only after both owners confirm.

Linked instances pin each other: the link config keeps `cas` pinned while linking, and each member's entry carries the authority its certificate is from, which the group trades like the rest of the membership. Calls to other instances trust those authorities and the public roots, so members behind a reverse proxy work as before.

## One authority for a group

The joining instance generates a key and asks the holder, the instance whose own authority issued the initiator's certificate, at `LINK_CERTIFICATE_PATH`, signed with its link key. The holder signs only for the `.local` name in that member's own address. The member keeps the certificate beside its own authority, shares with it, renews it before it ends and goes back to its own when it leaves. Make it lead doesn't move the authority.

## Add a phone

The service runs a plain HTTP server on the LAN address, port 3140, while it shares with its own certificates. It answers only `GET` at the network name or address and four routes, all needing a code from **Add a phone** that lasts ten minutes and binds to the first device that uses it:

| Route                       | Gives                                                             |
| --------------------------- | ----------------------------------------------------------------- |
| `/phone?code=`              | The setup page, iPhone or Android by its user agent               |
| `/phone/visor.mobileconfig` | An unsigned profile with the authority and a home screen web clip |
| `/phone/ca.der`             | The authority's certificate, DER, saved as `visor-<name>.crt`     |
| `/phone/ca.pem`             | The same certificate as PEM                                       |

The iPhone page also offers `visor://pair?origin=<HTTPS origin>&ca=<SHA-256 of the DER, hex>&code=<code>` for the native app. The page checks trust by loading the app icon from the HTTPS address, which the LAN proxy already allows across sites. Phones still sign in with the owner password; the code unlocks only public material.

## Known gaps

- Anyone who can tamper with traffic on the home network can swap the certificate the setup page hands out, since it's plain HTTP. The owner sees the instance's name on the profile, but nothing proves it.
- A `_visor._tcp` or Avahi publisher left by a backend that died keeps advertising until that process ends, so Nearby can list an instance that isn't there. Visor only cleans up stale `dns-sd -P` publishers.
- A linked group's authority stays with its holder. If the holder leaves, members keep their certificates until they end, then fall back to their own authorities.
- Home Assistant pins a fingerprint that changes when the certificate is reissued.
- A frame trusts the authorities it fetched last. An instance that joins a group switches to the group's certificate at once, before its frames have fetched the group's authority, so those frames need pairing again. Leaving is fine: they still hold the instance's own. The same goes for a linked instance whose owner's files served: it takes no group certificate until the files go, so its frames hold only its own authority, and moving the files aside makes it adopt the group's and drop them.
