# Sharing, certificates and linking on the home network

How Visor shares itself on a LAN without a reverse proxy, covering `.local` naming, an internal CA, mDNS discovery, code-matched linking, and phone setup. See [Share on this network](../../apps/site/src/content/docs/docs/settings/instances.md#share-on-this-network) for user docs.

## Where it lives

| Path                                         | Role                                                             |
| -------------------------------------------- | ---------------------------------------------------------------- |
| `apps/app/src/server/sharing/`               | LAN HTTPS proxy, Host/Origin policy, runtime, and service        |
| `apps/app/src/server/sharing/authority.ts`   | Internal CA and server cert generation in raw DER                |
| `apps/app/src/server/link/pairing.ts`        | Code-matched instance linking                                    |
| `apps/app/src/server/link/signing.ts`        | Ed25519 keys, signed calls and the nonce memory                  |
| `apps/app/src/server/link/group-document.ts` | The leader-signed group and how a member checks one              |
| `apps/app/src/web/settings/instances/`       | Sharing, Nearby, pairing dialogs, and Add a phone in the web app |
| `apps/macos/VisorMac/Settings/Instances/`    | The same screens in the Mac app                                  |
| `packages/shared/src/sharing/sharing.ts`     | Wire schemas and network name validation                         |

Only the real backend runs the LAN listener; dev servers, tests, and the demo report sharing unavailable.

Two buttons are only in the web app's Settings, so someone who uses the Mac app has to open the web app for them: **Trust on this Mac**, and **Take the new certificates** after a group's CA changed.

## The network name

- Owners choose the `<name>` segment in `visor-<name>.local`, stored in the `sharing` secrets row.
- Availability runs a brief mDNS query (`dns-sd -G v4` on macOS, `avahi-resolve` on Linux), ignoring answers from this host.
- A linked member addressed by `.local` cannot rename itself; one linked by another address (such as a reverse proxy) can.

## Certificates

- `authority.ts` generates DER certificates using Node's `crypto` with no extra libraries. CA name constraints allow only `.local`, private, and loopback ranges.
- Server certs expire in 397 days (under Apple's 825-day cap for custom CAs) and renew on rename or 1 month before expiry. Every cert an instance serves, its own or the group's, is for one server key kept in `sharing-tls` (`key`), through renewals, renames and linking. A profile from before it was kept goes on with the key it served with.
- **No IP SANs.** Bun's BoringSSL rejects IP SANs under CAs with IP constraints, so IP-addressed callers cannot verify hostnames.
- **Never overwrite an unreadable `sharing-tls` row.** Replacing the CA breaks every paired phone, keychain, frame, and member; signing fails with `UnreadableCertificatesError` for Settings to display.
- User-provided files in `credentials/tls` override built-in certs, preserving reverse proxy and `mkcert` setups.
- On macOS, **Trust on this Mac** trusts the CA in the login keychain (never the system keychain), and turning sharing off removes it.

## Wall frames

- A frame setup code carries the server cert's SHA-256 and `ca` (the CA fingerprint) via `frame/pairing.ts`.
- Public `GET /api/frame/authorities` (`FrameAuthorities`) returns `authorities`, the group CA when linked, then this instance's CA, and `keys`, the SHA-256 of the server key's SPKI DER. Both come even while serving custom TLS files, and the key is made then if there's none, so frames learn them ahead of migration.
- `MainActivity.kt` (`apps/frame/android`) fetches both over its trusted connection, on startup and every 6 hours, or 5 minutes after a failed try. `Trust.kt` keeps them only if `keys` names at least one and the setup code's `ca`, when it had one, is among the authorities. Besides its pin, it accepts a cert only if a listed CA signed it **and** its key is listed. No dates or hostnames, since frames connect by IP. Another cert from the same CA, like a removed member's of the group, fails the key check.
- **Renewal.** Visor lists the key, not each cert, and keeps the key. A renewed or renamed cert, or the group's cert once the instance links, is then for a key the frame already holds. That's simpler than listing each next cert before it serves, and it doesn't need the frame to poll inside a window. Replacing the key means pairing frames again.
- **Upgrading.** A frame that kept authorities before Visor named keys trusts them as it did until its next fetch, on launch, and keeps the keys from then on. A Visor that names no keys leaves it that way. Until that fetch, a removed member on the path still passes, and can answer the fetch itself with its own key or none; a new setup code closes that.

Migrating from custom TLS files to Visor's CA without re-pairing a frame:

1. Update the frame app via Settings > Frame to a build supporting CA trust.
2. Wait until Settings > Frame reports **trusts Visor's authority**.
3. If linked, wait for the frame to fetch the group CA.
4. Move the custom files aside (keep backups) and restart sharing; restoring them recovers the frame if needed.

## Advertising and Nearby

- Publishes `_visor._tcp` (`dns-sd -R` or `avahi-publish`) alongside `_https._tcp` with TXT fields `id`, `url`, `name`, look, and `ca`.
- On Linux, Avahi publishes the `.local` name's IPv4 address and, when the same interface has one, an IPv6 address, preferring its link-local one. Without an AAAA record, macOS waits 5 s for one on every lookup, which pushes Mac-to-Linux link calls past their deadlines. Visor reads both again on each 30 s check and re-advertises one that changed.
- Re-checks the LAN IP every 30 s and restarts sharing if it changed.
- Nearby browses briefly, Zod-validates TXT records, and caches for 5 s. Linking treats TXT data as untrusted and re-verifies it.
- Anything on the LAN can advertise any id, name or badge, so a Nearby row is keyed by id, CA fingerprint and address together. A copied id shows as a second row and never replaces the first. Only rows with a `.local` address and a CA fingerprint are listed, since that is all code-matched linking can pin. Settings shows each row's hostname and the start of its fingerprint.
- The check that the address matches the host the service resolved to is not made: on macOS `dns-sd -R` registers `_visor._tcp` under the machine's own Bonjour name, not `visor-<name>.local`.

## Linking with a matching code

Unauthenticated `LINK_PAIR_PATH` limits each client address to 10 steps a minute and all clients to 40, and refuses instances that are already linked. One request waits at a time, for three minutes. The same client asking again takes its place, and any other gets a 429 until it ends. After the first step, every step the initiator sends is pinned to the CA the responder answered with:

1. Initiator sends its address, name, CA, `sha256(nonceI)`, `LINK_VERSION` and, when it is in a group whose authority another member holds, that holder's address, over unverified TLS. A responder on another version refuses and names the Visor to update. The initiator does the same with the version in the answer.
2. Responder returns its CA, `nonceR` and version; initiator checks the CA against the advertised fingerprint and pins it.
3. Initiator reveals `nonceI`; responder verifies the commitment.
4. Both derive six digits from `sha256("visor-link-2" | fp(responder CA) | fp(initiator CA) | nonceI | nonceR | initiator URL | responder URL | holder or empty)`. Both show them: the initiator in its dialog, the responder in a prompt in every signed-in tab and in a push notification, sent under one tag at most twice a minute.
5. The owner confirms on both, in either order, through each one's signed-in session: **Codes match** on the initiator, **Approve** on the responder. **Deny** on the responder, or closing the initiator's dialog (`cancel`), ends it on both.
6. The responder sends the initiator an unpinned `answered` note that carries only the request id. The note proves nothing, so the initiator asks the responder itself with a pinned `check`, one at a time, and again when the owner presses **Codes match**. The initiator sends a normal pinned invite (`confirm`) only once the responder says it was approved and the initiator's owner pressed **Codes match**. The responder follows the invite only to the address in the transcript. A denial ends the initiator's request. If the note is lost, pressing **Codes match** afterwards still asks the responder.

The commitment prevents an active MITM from choosing a CA or nonce after seeing the peer's. A rewritten address, CA or holder changes the code on one side only, so an owner comparing the two sees them differ. Confirming on both sides protects both. A device advertising a copied Nearby row can approve its own request, but the Visor the owner meant never shows that code, so the owner never presses **Codes match** for it.

## The group and who may change it

- Each instance makes an Ed25519 pair when it starts or joins a group. The private half stays in its `link` secrets row; the public half (raw 32 bytes, base64url) is in its member entry.
- The group is a document the leader signs: canonical JSON of `master`, `members`, `version` and `handoffs`, kept and passed on byte for byte with its signature. Only the leader edits it, raising `version` each time.
- An instance takes a group only when its version is higher than the one held. The group must also be signed by the leader that instance already knows, or by one the lead was handed to since. Each handoff is signed by the leader handing on, and the last eight ride in the document, so a member that was away follows them. Who delivers the document does not matter.
- A member asks the leader for changes over `LINK_MEMBERSHIP_PATH`: adding an instance it accepted an invite from, removing one, or handing the lead on. Members report their own name, badge, CA and `.local` name with each sync, and the leader writes them into the group.
- Removing a member sends it the new group in a signed call and ignores the answer, then trades with everyone else at once. From then its calls are refused everywhere: it is no longer a member, so no signature of its checks out.
- An instance joining has no leader yet, so it takes the group in the accept response on the strength of the invite. First it checks that the leader the group names signed it, and that it lists the joiner under the key it just made.
- A stored link that `parseLinkConfig` can't read, such as one from before calls were signed, counts as no link. Visor doesn't tell the owner, and the instance has to link again.

## One authority for a group

- The CA holder's member entry carries the group CA as `holds`. Only the leader writes it: it takes the authority itself while nobody holds it, and keeps a member's for as long as that member reports holding the same one. No member can name itself holder or swap the CA.
- Every CA taken from another instance must be a CA with exactly Visor's critical name constraints, or it is dropped or refused. That goes for a member's, the group's, one pinned by pairing and one an issued certificate claims. One that could vouch for any site never reaches a pin, a served list, a keychain or a phone profile.
- Members sharing with built-in certs request signing from `LINK_CERTIFICATE_PATH` on the 30 s sharing watch (2-minute retry on failure) when missing a group-signed cert or nearing expiry.
- The holder signs one name per member: the host of its `.local` address, or for a member the group knows by another address the one `.local` name it registered. Registration is first come; a name that is another member's address or registration is not given out.
- A first group certificate, taken as the owner links, needs no second word. If the group's CA changes after that, nothing from the new one is asked for or served until the owner presses **Take the new certificates** in the web app's Settings, which shows the holder and both fingerprints.
- Phone setup, mDNS `ca`, and **Trust on this Mac** always use the CA behind the currently served cert. Trusting a new one takes every authority this Mac trusted before back out of the login keychain, and turning sharing off takes out all of them.

## Calls between instances

- What instances have on, for Needs you and the linked lists, is told rather than polled (`link/linked-now.ts`). An instance remembers the answer each peer last took over `LINK_NOW_PATH`, and once that answer would differ it tells that peer, down the peer's open line if it holds one and with a post to `LINK_CHANGED_PATH` otherwise, at most once per `TELL_REST_MS` and not again until the peer has read it. The peer reads again and pushes the new rows down its open needs and dashboard streams. The answer's `standings` say how each run and command another instance sent here stands, so the watcher of one (`orchestration/run-news.ts`) waits for that to change, or for a VM's chat list to, and looks at the run only then. It looks after `HEARD_MS` anyway. It looks sooner when nothing says how the work stands, when neither instance leads, since a word may not get through between two followers, and after a look that got no answer. A leader reads a follower again when its line opens, because a restarted instance no longer knows whom to tell. An answer nobody corrected is read again after `LINKED_NOW_MS`, which covers a lost call and a peer on an older Visor, whose 404 to `LINK_CHANGED_PATH` is ignored.
- Shared settings, the group and synced records are pushed (`link/in-step.ts`). A follower trades with the leader, and the leader with every follower, when what it holds differs from what that peer last agreed to. It looks when something here changes (a commit to the root conversation, a setting, the owner's profile, the window look, how this instance shares), and when it starts. A trade goes on until neither side has more to give. A peer that didn't answer is tried again when something here changes, when it calls, or when the away watch behind `link/linked-now.ts` reaches it. The leader's answer over `LINK_NOW_PATH` carries a digest of what it holds, and a follower trades when that digest changes. A setting or instance list that couldn't be saved is taken on the next trade, and mending `config.json` starts one. No timer repeats the trade. When a synced reminder comes due, a follower asks the leader once, to know whether to hold it here. Past 60 trades a minute with one peer, Visor logs a warning and waits `TELL_REST_MS` between trades, so two that can't agree never spin.
- A follower holds one line open to its leader (`link/line.ts`), a signed call to `LINK_LINE_PATH` that stays open as an event stream, so a leader that can't call it can still tell it. The line carries a word and never contents: `changed` when what `LINK_NOW_PATH` answers would differ, which the follower reads again only while someone is looking, and `sync` when the digest changed, which it always reads and trades on. The leader doesn't trade with a follower that has a line; it says `sync` and the follower comes. The one exception is a change to how the leader shares, such as a new name: it also trades directly with the member that holds the group's authority and waits for it, since that member signs only a name it has heard. The line pings every 5 s. After 15 s of silence, or when it ends, the follower opens it again if the leader still answers, a second later and then with a growing wait, and otherwise when the away watch finds the leader back, which it does at once when a trade gets through. It reads once each time it opens, so nothing said in between is lost. A leader on an older Visor doesn't know the path, so the follower goes without and tries again only once the leader comes back from being away or its answer carries a digest. The leader closes a line when its member leaves, when the same member opens another, when it stops leading (after a last `sync`, so the follower learns who leads now) and when it closes.
- Inter-instance calls go through `post` (`link/trade.ts`), `pairing.ts`, push forwarding, or instance status checks.
- `LINK_BACKEND_PATH` takes `status`, `restart` and `update`. `update` carries nothing else: the machine that gets it asks GitHub for the latest release and installs that ([how](monorepo.md#new-versions)). Its status says how the update goes, and a Visor that leaves `update` out of its status is too old to be asked. The status names a Linux package, not the command for it, so what someone copies into a terminal never comes from another machine. A machine that is updating the group itself refuses, since its restart would end that run.
- Usage is asked for, not pushed. While someone looks at the Usage page, its instance asks each member over `LINK_USAGE_PATH` for its own spend per chat, day and model (`usage-history/linked.ts`), and adds it up. A member answers only for itself, one that's away isn't asked, and an older Visor's 404 leaves it named as not counted.
- Every trade carries `LINK_VERSION`, which is 3 since the synced password became `{ hash, changed }`. An instance refuses a trade from a newer one with "A linked instance is newer. Update this one." and from an older one with "A linked instance runs an older Visor. Update it to keep them in step." Mixed versions stop trading settings, the password among them, instead of misreading each other.
- Every call but `accept` and `pair` is signed. It carries `X-Visor-Instance`, `X-Visor-Timestamp` (Unix ms), `X-Visor-Nonce` (32 hex) and `X-Visor-Signature` (Ed25519, base64url). The signature is over these lines joined with `\n`: `visor-link-sig-2`, the method, the callee's origin as the caller addressed it, the path with its query, the timestamp, the nonce, and the SHA-256 hex of the exact body bytes.
- The `linked` middleware (`link/middleware.ts`) is the one place a call is verified, once. The member named must be current, and the time within 60 s of this clock. The signed origin must be this instance's own address, and the signature good for that member's key. The nonce must be unseen in the last 120 s, in a bounded memory that refuses new calls rather than forget early. Every failure is a bare 401. It reads the body before the route does and hands the same bytes on. `signedJson`, its form for a route whose body is a JSON object, parses those bytes once with the route's parser for `c.req.valid('json')` instead. Each feature exports a parser, such as `parseExchange` or `parseLinkedRun`. The route states its size limit and its schema only there, and the services take checked input.
- Handlers receive the verified member, never headers. After an await they ask `link.current(caller)`, which fails once that member is gone or has a new key.
- The LAN proxy forwards the four headers only to `KEYED_PATHS`.
- `.local` addresses trust group, member, and system CAs; public addresses trust system CAs only.
- Signed calls never follow redirects. A 404 or sign-in redirect usually indicates an older peer; a clock more than a minute off shows as a bare 401.
- Shared settings and synced records are last-writer-wins by timestamp. Another instance's stamp counts for no later than five minutes past this clock, a stamp alone on an unchanged value is no change, and a local edit is stamped past the value it replaces.
- Inspect all members without printing keys using `bun run instances:check` (checkout) or `visor durable instances` (Mac app).

## Add a phone

When sharing with built-in certs, Visor serves plain HTTP on port 3140 (`GET` only) gated by a 10-minute code from **Add a phone** bound to the first device:

- `/phone?code=` for the iOS/Android setup page
- `/phone/visor.mobileconfig` for an unsigned profile with the CA and web clip
- `/phone/ca.der` and `/phone/ca.pem` for the raw CA

The QR opens the computer's LAN IP address, not its `.local` name, which any device on the network can answer for. It carries `ca`, the CA's SHA-256, beside the code, and **Add a phone** shows the start of it. The QR is read off the owner's screen, so that fingerprint is one the network cannot change; anything the plain HTTP page says, including the `ca` in its `visor://pair?origin=...&ca=...&code=...&caUrl=...` link, is not. An app that scans the QR should pin by the QR's `ca`, and the owner can compare the fingerprint the phone shows with the one in Settings. Codes gate public setup assets only; login still requires the owner password.

## Known gaps

- Port 3140 setup is plain HTTP, so a LAN attacker who gets between the phone and the computer (ARP spoofing) can tamper with the delivered CA and page. Only the QR's own `ca` and the fingerprint shown in Settings are out of its reach, and a phone set up through Safari checks neither unless the owner compares them.
- The sign-in page names every linked instance's address to whoever loads it. Its Content-Security-Policy has to list the instances that may frame it, and a framed instance shows that page before its owner signs in.
- A crashed backend leaves orphaned `dns-sd`/`avahi-publish` processes until sharing restarts and kills stale publishers.
- If the CA holder leaves, the leader's own CA becomes the group's. Each member waits for its owner to confirm the new fingerprint, and phones and Macs must re-trust it. The old CA stays trusted on phones until the owner removes its profile, and its former holder still has its key. A Mac drops it the next time **Trust on this Mac** is pressed or sharing is turned off.
- Only the leader changes the group. With the leader gone for good, nobody can be removed or made lead: each remaining instance has to leave and link again.
- A member removed while it was offline never hears of it. It shows as linked there, with every call refused, until its owner leaves the group on it.
- A former leader that handed the lead on and was then removed can still capture a member that was offline the whole time, if it reaches that member before the new leader does. That member still holds it as leader, so it takes the former leader's calls and a group it signs at a higher version, then refuses the new leader. Change the password and have that member leave and link again if the former leader is out of your control.
- A member is trusted as the owner: it can sign the owner in on another member, start chats there and change shared settings, the password hash included. Removal ends that for the future only, so change the password after removing an instance you no longer control.
- Answers to signed calls are not themselves signed; they are trusted as far as the TLS connection they came over.
- A member with a clock more than a minute off is refused by the others. One more than five minutes fast holds its own changes to shared settings and synced records against later ones until the others' clocks reach its stamps.
- Nearby stops at 20 advertised names, so a host flooding `_visor._tcp` can crowd real ones out of the list.
- A `.local` member using custom certs (like `mkcert`) fails Bun TLS trust; link it via its reverse proxy URL instead.
- Invite codes to a `.local` leader require prior CA trust; use code-matched linking instead.
- Home Assistant pins the leaf cert fingerprint and requires re-setup after yearly renewal.
- Frames that haven't polled since linking must re-pair once the instance switches to the group CA.
