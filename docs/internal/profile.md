# Backups and fresh-user trials

`bun run profile` backs up Visor's files before you try a build, and sets them aside so you can try Visor as someone who has never run it. It runs from a checkout on macOS and Linux. Run it with no arguments for its commands.

It stops Visor first, the way the docs say to. On a Mac it quits the app, then runs `bun run backend:stop` from the checkout. On Linux it runs `systemctl --user stop visor`, then `backend:stop` if a backend still answers on port 3141. It never kills a process. If Visor doesn't stop in time, it says so, starts again whatever it had already stopped, and changes nothing. Afterwards it starts again only what it stopped, opening the app on a Mac, since the app starts its own backend. It refuses to run as root, or when `HOME` isn't your account's home.

## Back up before trying a build

```sh
bun run profile backup
```

This copies what [a backup holds](../../apps/site/src/content/docs/docs/install/data.md#backups) into `~/.visor-backups/<YYYYMMDD-HHMMSS>-<commit>`, with a `backup.json` that says who made it (`manual` or `update`), the build and when. Backups made before that file existed list as manual. The commit is the running build's. On a Mac that's the app's `CFBundleVersion`, and on Linux the commit of the checkout the service runs. The copies are clones. `cp -c` makes them on APFS and `cp --reflink=auto` on Linux, so they take almost no space until files change. Pi's folder is wherever Pi keeps it (`PI_CODING_AGENT_DIR` moves it). When that's outside your home, the backup leaves it out and says so.

The tool and Settings, Backups share one implementation, in `apps/app/src/server/backups`. The tool only adds stopping and starting Visor.

The app makes and restores backups only as its backend starts, before anything opens the profile. The running backend writes `~/.visor-backups/pending.json` and restarts. The next start removes that file before acting. A request left by a restart that never happened expires after ten minutes. If another backend still holds the profile's lock after the lock's stale time, the start puts the request back for the next one.

The start also makes an `update` backup when its build differs from the one in `state.json` and both are known, unless a backup the owner asked for ran in the same start. A backend run from a checkout names its build by the checkout's commit, so a service that moves to a new commit backs up first. The start then deletes the oldest `update` backups past the count in `settings.json`. Those settings stay in `~/.visor-backups` rather than `config.json`, since they belong to this machine. Each result goes in `state.json`, which Settings reads. Both backups and restores check for disk space on the volume that holds `~/.visor-backups`.

| Command                                | Does                                                                                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun run profile backups`              | Lists backups with their sizes                                                                                                              |
| `bun run profile restore <name>`       | Stops Visor, swaps in the backup's entries one by one, moves each one it replaces into `~/.visor-backups/replaced-<time>`, and starts Visor |
| `bun run profile prune --keep <count>` | Deletes all but the newest backups of either kind. Prune leaves `replaced-` folders alone                                                   |

A restore swaps only the entries the backup holds, so one without `.pi/agent` leaves Pi's files alone, and an older backup of the whole folder gives back only the entries above. It copies each entry beside its place, into `<folder>.restoring`, then renames it in. A restore that fails part way moves back everything it moved, keeps its copies in `replaced-<time>/unfinished`, and leaves Visor stopped. The backup stays as it was, so you can restore it again.

## Try Visor as a fresh user

| Command                                 | Does                                                                                                       |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `bun run profile fresh stash --no-pi`   | Sets Visor's and Pi's files aside and takes `pi` off the `PATH`, like a machine that has never seen either |
| `bun run profile fresh stash --with-pi` | Sets them aside and leaves a plain Pi with only your sign-ins (`auth.json`) and models (`models.json`)     |
| `bun run profile fresh restore`         | Puts everything back, and keeps what the trial created in a `trial-<time>` folder                          |
| `bun run profile fresh status`          | Says what is set aside                                                                                     |

It sets aside `~/.config/visor`, `~/.cache/visor`, `~/.pi` and `~/.agents`, and on a Mac the app's folders in `~/Library/Application Support`, `~/Library/WebKit` and `~/Library/Caches`. Your `gh`, `jira`, Claude Code and Codex logins, your shell profile and your Keychain aren't reset.

Everything goes into `~/.visor-fresh-user`. Nothing is deleted or overwritten. Each step is a rename, written to a manifest before it happens, so `fresh restore` also finishes a stash that stopped half way. A `fresh restore` that fails leaves Visor stopped too, and says which folders still hold your files. After a `--with-pi` trial, restore carries renewed sign-ins back to your `auth.json`, so no provider asks you to sign in again. Delete a `trial-` folder yourself when you're done with it. Backups and restores refuse to run while a trial is set aside.

## Practice on a pretend home

Add `--practice` and point `HOME` at a folder that isn't your home to see what a command does. It doesn't stop Visor, and it touches nothing outside that folder, `pi` commands on your `PATH` included.

```sh
HOME=$(mktemp -d) bun run profile fresh stash --no-pi --practice
```

Its tests in `tooling/profile` work the same way, on a temporary home.
