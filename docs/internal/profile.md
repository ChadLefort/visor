# Backups and fresh-user trials

`bun run profile` backs up Visor's data before testing a build and stashes it aside for fresh-user trials on macOS and Linux. Run it with no arguments for usage; tests live in `apps/app/src/build/profile`.

## Rules it keeps

- Stops Visor first and restarts only what it stopped. On macOS it quits the app then runs `bun run backend:stop`; on Linux it runs `systemctl --user stop visor`, then `backend:stop` if port 3141 still answers.
- Never force-kills processes. If Visor doesn't stop in time, it restarts what it stopped and exits without modifying files.
- Refuses to run as root or when `HOME` doesn't match your user account.
- Refuses backup and restore while a fresh-user trial is stashed.

## Backups

| Command                                | Does                                                                                                                                    |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run profile backup`               | Copies [backup entries](../../apps/site/src/content/docs/docs/install/data.md#backups) to `~/.visor-backups/<YYYYMMDD-HHMMSS>-<commit>` |
| `bun run profile backups`              | Lists backups and sizes                                                                                                                 |
| `bun run profile restore <name>`       | Restores entries, moving replaced ones to `~/.visor-backups/replaced-<time>`                                                            |
| `bun run profile prune --keep <count>` | Keeps the newest N backups total across `manual` and `update`, leaving `upgrade` backups and `replaced-` directories alone              |

- Both the CLI and Settings > Backups share `apps/app/src/server/backups`; the CLI only adds stop/start handling.
- Uses copy-on-write clones (`cp -c` on APFS, `cp --reflink=auto` on Linux) for near-zero initial disk cost, checking free space on the `~/.visor-backups` volume first.
- `backup.json` records `manual`, `update` or `upgrade`, build commit (`CFBundleVersion` on macOS, service checkout on Linux), and timestamp.
- Pi follows `PI_CODING_AGENT_DIR`; a Pi directory outside your home is skipped and noted.
- In-app backups and restores run only on backend startup before opening the profile. The backend writes `~/.visor-backups/pending.json` (10-minute expiry) and restarts; if another backend holds the lock past stale time, the request waits for the next start.
- Startup writes an `update` backup when the build differs from `state.json` (unless a manual backup ran in that start), or an `upgrade` backup when the stored data needs upgrading. It prunes `update` backups using the machine-local count in `~/.visor-backups/settings.json`.
- Settings split across `config.json` (portable, may be a dotfiles symlink) and `local.json` (machine-local), owned by `apps/app/src/server/settings/file-settings.ts` and `scope.ts`. Backups preserve a symlinked `config.json` as a symlink and restores put the link back.
- Restore replaces every entry in each part the backup holds (the Visor profile or Pi's directory), so an entry the backup lacks moves to `replaced-<time>` too. A part missing from the backup stays as it is. It works by swapping (copying to `<directory>.restoring` then renaming). Mid-restore failures roll everything back, keep partial copies in `replaced-<time>/unfinished`, leave Visor stopped, and leave the backup intact.

## Try Visor as a fresh user

| Command                                 | Does                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------- |
| `bun run profile fresh stash --no-pi`   | Stashes Visor and Pi files and removes `pi` from `PATH`                   |
| `bun run profile fresh stash --with-pi` | Stashes files, leaving a clean Pi with only `auth.json` and `models.json` |
| `bun run profile fresh restore`         | Restores files and saves trial output in `trial-<time>`                   |
| `bun run profile fresh status`          | Shows what is currently stashed                                           |

- Stashes `~/.config/visor`, `~/.cache/visor`, `~/.pi`, `~/.agents`, and on macOS `~/Library/Application Support`, `~/Library/WebKit`, and `~/Library/Caches` app directories. Leaves `gh`, `jira`, Claude Code, Codex, shell profiles, and Keychain untouched.
- Renames entries into `~/.visor-fresh-user`, recording each rename in a manifest first so `fresh restore` can recover an interrupted stash without deleting or overwriting anything.
- Failed `fresh restore` leaves Visor stopped and prints which directories still hold your files.
- After `--with-pi`, restore copies renewed logins back into your `auth.json`. Delete `trial-` directories manually.

## Practice on a pretend home

Pass `--practice` with a temporary `HOME` to dry-run without stopping Visor or touching anything outside that directory (including `pi` on `PATH`):

```sh
HOME=$(mktemp -d) bun run profile fresh stash --no-pi --practice
```
