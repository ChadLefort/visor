# Sharing, certificates and linking on the home network

How Visor shares itself on a LAN without a reverse proxy, covering `.local` naming, an internal CA, mDNS discovery, code-matched linking, and phone setup. See [Share on this network](../../apps/site/src/content/docs/docs/settings/instances.md#share-on-this-network) for user docs.

## Where it lives

| Path                                       | Role                                                      |
| ------------------------------------------ | --------------------------------------------------------- |
| `apps/app/src/server/sharing/`             | LAN HTTPS proxy, Host/Origin policy, runtime, and service |
| `apps/app/src/server/sharing/authority.ts` | Internal CA and server cert generation in raw DER         |
| `apps/app/src/server/link/pairing.ts`      | Code-matched instance linking                             |
| `apps/app/src/web/settings/instances/`     | Sharing, Nearby, pairing dialogs, and Add a phone UI      |
| `packages/shared/src/sharing.ts`           | Wire schemas and network name validation                  |

Only the real backend runs the LAN listener; dev servers, tests, and the demo report sharing unavailable.

## The network name

- Owners choose the `<name>` segment in `visor-<name>.local`, stored in the `sharing` secrets row.
- Availability runs a brief mDNS query (`dns-sd -G v4` on macOS, `avahi-resolve` on Linux), ignoring answers from this host.
- A linked member addressed by `.local` cannot rename itself; one linked by another address (such as a reverse proxy) can.

## Certificates

- `authority.ts` generates DER certificates using Node's `crypto` with no extra libraries. CA name constraints allow only `.local`, private, and loopback ranges.
- Server certs expire in 397 days (under Apple's 825-day cap for custom CAs) and renew on rename or 1 month before expiry.
- **No IP SANs.** Bun's BoringSSL rejects IP SANs under CAs with IP constraints, so IP-addressed callers cannot verify hostnames.
- **Never overwrite an unreadable `sharing-tls` row.** Replacing the CA breaks every paired phone, keychain, frame, and member; signing fails with `UnreadableCertificatesError` for Settings to display.
- User-provided files in `credentials/tls` override built-in certs, preserving reverse proxy and `mkcert` setups.
- On macOS, Settings trusts the CA in the login keychain (never the system keychain) and removes it when sharing stops.

## Wall frames

- A frame setup code carries the server cert's SHA-256 and `ca` (the CA fingerprint) via `frame/pairing.ts`.
- Public `GET /api/frame/authorities` returns the group CA when linked, then this instance's CA, even while serving custom TLS files so frames learn the CA ahead of migration.
- `Trust.kt` (`apps/frame/android`) fetches the list on startup and every 6 hours over its trusted connection, storing it only if its setup code's `ca` is present. It verifies issuer and signature only (no dates or hostnames, since frames connect by IP), accepting any cert signed by that CA including group members.

Migrating from custom TLS files to Visor's CA without re-pairing a frame:

1. Update the frame app via Settings > Frame to a build supporting CA trust.
2. Wait until Settings > Frame reports **trusts Visor's authority**.
3. If linked, wait for the frame to fetch the group CA.
4. Move the custom files aside (keep backups) and restart sharing; restoring them recovers the frame if needed.

## Advertising and Nearby

- Publishes `_visor._tcp` (`dns-sd -R` or `avahi-publish`) alongside `_https._tcp` with TXT fields `id`, `url`, `name`, look, and `ca`.
- Re-checks the LAN IP every 30 s and restarts sharing if it changed.
- Nearby browses briefly, Zod-validates TXT records, and caches for 5 s. Linking treats TXT data as untrusted and re-verifies it.

## Linking with a matching code

Unauthenticated `LINK_PAIR_PATH` rate-limits to 20 requests/minute, allows one pending request (3-minute TTL), and rejects already-linked instances:

1. Initiator sends address, name, CA, and `sha256(nonceI)` over unverified TLS.
2. Responder returns its CA and `nonceR`; initiator verifies against the advertised `ca` and pins it.
3. Initiator reveals `nonceI`; responder verifies the commitment.
4. Both display six digits derived from `sha256("visor-link-1" | fp(responder CA) | fp(initiator CA) | nonceI | nonceR)`.
5. After both owners confirm, initiator sends a normal pinned invite and responder accepts only from that verified instance.

The commitment prevents an active MITM from choosing a CA or nonce after seeing the peer's. Keys and membership transfer only after confirmation; members pin each other's CAs and sync them with membership.

## One authority for a group

- The CA holder stores the group CA in its member entry as `holds`. The leader claims it if unheld and retains it across leadership changes (ties break by lowest address).
- Members sharing with built-in certs request signing from `LINK_CERTIFICATE_PATH` on the 30 s sharing watch (2-minute retry on failure) when missing a group-signed cert or nearing expiry.
- The holder signs only the member's `.local` address, or for reverse-proxied members any `.local` name not owned by itself or another `.local` member.
- Phone setup, mDNS `ca`, and **Trust on this Mac** always use the CA behind the currently served cert.

## Calls between instances

- Inter-instance calls go through `post` (`link/trade.ts`), `pairing.ts`, push forwarding, or instance status checks.
- `.local` addresses trust group, member, and system CAs; public addresses trust system CAs only.
- Signed calls never follow redirects. A 404 or sign-in redirect usually indicates an older peer.
- Inspect all members without printing keys using `bun run instances:check` (checkout) or `visor durable instances` (Mac app).

## Add a phone

When sharing with built-in certs, Visor serves plain HTTP on port 3140 (`GET` only) gated by a 10-minute code from **Add a phone** bound to the first device:

- `/phone?code=` for the iOS/Android setup page
- `/phone/visor.mobileconfig` for an unsigned profile with the CA and web clip
- `/phone/ca.der` and `/phone/ca.pem` for the raw CA

The iPhone page links `visor://pair?origin=...&ca=...&code=...&caUrl=...` for the native app, which accepts the downloaded CA only if its hash matches `ca`. Codes gate public setup assets only; login still requires the owner password.

## Known gaps

- Port 3140 setup is plain HTTP, so a LAN attacker can tamper with the delivered CA.
- A crashed backend leaves orphaned `dns-sd`/`avahi-publish` processes until sharing restarts and kills stale publishers.
- If the CA holder leaves, the leader mints a new CA and phones/Macs must re-trust it.
- A `.local` member using custom certs (like `mkcert`) fails Bun TLS trust; link it via its reverse proxy URL instead.
- A reverse-proxied member can request signing for another member's `.local` name if that member isn't linked at its `.local` address (limited to already-linked members).
- Invite codes to a `.local` leader require prior CA trust; use code-matched linking instead.
- Home Assistant pins the leaf cert fingerprint and requires re-setup after yearly renewal.
- Frames that haven't polled since linking must re-pair once the instance switches to the group CA.
