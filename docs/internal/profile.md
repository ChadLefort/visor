# Backups and fresh-user trials

`bun run profile` backs up Visor's files before you try a build, and sets them aside so you can try Visor as a new user. It runs from a checkout on macOS and Linux. Run it with no arguments for its commands. Its tests are in `tooling/profile`.

## Rules it keeps

- It stops Visor first and starts again only what it stopped. On a Mac it quits the app, then runs `bun run backend:stop`. On Linux it runs `systemctl --user stop visor`, then `backend:stop` if a backend still answers on port 3141.
- It never kills a process. If Visor doesn't stop in time, it restarts what it had stopped and changes nothing.
- It refuses to run as root, or when `HOME` isn't your account's home.
- Backups and restores refuse to run while a fresh-user trial is set aside.

## Backups

| Command                                | Does                                                                                                                                           |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run profile backup`               | Copies [what a backup holds](../../apps/site/src/content/docs/docs/install/data.md#backups) into `~/.visor-backups/<YYYYMMDD-HHMMSS>-<commit>` |
| `bun run profile backups`              | Lists backups with their sizes                                                                                                                 |
| `bun run profile restore <name>`       | Swaps in the backup's entries and moves each one it replaces into `~/.visor-backups/replaced-<time>`                                           |
| `bun run profile prune --keep <count>` | Deletes all but the newest backups of either kind, and leaves `replaced-` folders alone                                                        |

- The tool and Settings, Backups share one implementation, `apps/app/src/server/backups`. The tool only adds stopping and starting Visor.
- Copies are clones (`cp -c` on APFS, `cp --reflink=auto` on Linux), so they cost almost no space until files change.
- `backup.json` records who made it (`manual` or `update`), the build and when. The commit is the running build's: the app's `CFBundleVersion` on a Mac, the service's checkout on Linux.
- Pi's folder follows `PI_CODING_AGENT_DIR`. A Pi folder outside your home is left out, and the backup says so.
- The app makes and restores backups only as its backend starts, before anything opens the profile. The running backend writes `~/.visor-backups/pending.json` and restarts. A request whose restart never happened expires after ten minutes. If another backend still holds the profile's lock past its stale time, the request waits for the next start.
- A start makes an `update` backup when its build differs from the one in `state.json`, unless an owner backup ran in the same start, then prunes `update` backups past the count in `~/.visor-backups/settings.json`. That file lives there, not in `config.json`, because it belongs to the machine.
- Settings live in two profile files, both owned by `apps/app/src/server/settings/file-settings.ts`: `config.json`, which follows the owner and may be a link into a dotfiles repo, and `local.json`, this machine's own. `scope.ts` says which setting goes where. A backup copies a stowed `config.json` as the link, so the dotfiles repo keeps the file's history, and a restore puts the link back.
- Backups and restores check for disk space on the volume that holds `~/.visor-backups`.
- A restore swaps only the entries the backup holds, so a backup without `.pi/agent` leaves Pi alone. It copies each entry to `<folder>.restoring`, then renames it in. A restore that fails part way moves everything back, keeps its copies in `replaced-<time>/unfinished` and leaves Visor stopped. The backup is untouched, so you can try again.

## Try Visor as a fresh user

| Command                                 | Does                                                                             |
| --------------------------------------- | -------------------------------------------------------------------------------- |
| `bun run profile fresh stash --no-pi`   | Sets Visor's and Pi's files aside and takes `pi` off the `PATH`                  |
| `bun run profile fresh stash --with-pi` | Sets them aside and leaves a plain Pi with only `auth.json` and `models.json`    |
| `bun run profile fresh restore`         | Puts everything back and keeps what the trial created in a `trial-<time>` folder |
| `bun run profile fresh status`          | Says what is set aside                                                           |

- It sets aside `~/.config/visor`, `~/.cache/visor`, `~/.pi`, `~/.agents` and, on a Mac, the app's folders in `~/Library/Application Support`, `~/Library/WebKit` and `~/Library/Caches`. Logins for `gh`, `jira`, Claude Code and Codex, your shell profile and the Keychain stay as they are.
- Everything moves into `~/.visor-fresh-user` by rename, and each rename is written to a manifest first, so `fresh restore` also finishes a stash that stopped half way. Nothing is deleted or overwritten.
- A failed `fresh restore` leaves Visor stopped and names the folders that still hold your files.
- After a `--with-pi` trial, restore carries renewed sign-ins back to your `auth.json`.
- Delete `trial-` folders yourself.

## Practice on a pretend home

`--practice` with `HOME` pointed at a folder that isn't your home shows what a command does. It doesn't stop Visor and touches nothing outside that folder, `pi` on your `PATH` included.

```sh
HOME=$(mktemp -d) bun run profile fresh stash --no-pi --practice
```
