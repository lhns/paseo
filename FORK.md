# What this fork changes

An unofficial fork of [Paseo](https://github.com/getpaseo/paseo), not affiliated with its author. It
changes how Paseo looks and works where we found it confusing, and needs nothing but Paseo: no
plugin and no server of its own. Paseo's licence applies ([LICENSE](LICENSE)).

- Branch `fork`: a Paseo release plus one commit per change below. `main` mirrors upstream.
- Upstream's workflows for releases and deployments are removed here; only its CI runs.
- A change belongs here if it helps in a plain Paseo. What needs a certain platform doesn't.

Based on v0.23.3 (1fa35614e).

### A newer Paseo

Each release of Paseo is a branch of its own beside `main`, so merging one would count the commits of
the last one as ours. The changes move instead, and a merge without content ties them to what was
there, so that `fork` only ever moves forward:

```sh
last=$(git log -1 --merges --format=%H --grep='^Tie ' fork)
git checkout -b paseo-NEW $last^1
git rebase --onto vNEW vOLD                                          # one commit per change
git cherry-pick $(git rev-list --reverse --no-merges $last..fork)    # fold these into their change
git merge -s ours fork -m "Tie the changes on vNEW to the fork before them"
```

Merge the pull request with a merge commit, never squashed or rebased. An entry of this table that
Paseo has by then goes, with its commit.

## Try it

The image `ghcr.io/lhns/paseo:latest` has Paseo's server, its web app, Claude Code and Codex (amd64):

```sh
docker run -d --name paseo -p 127.0.0.1:6767:6767 -e PASEO_PASSWORD=choose-one \
  -v paseo-home:/home/paseo -v paseo-code:/workspace ghcr.io/lhns/paseo:latest
```

Open http://localhost:6767, enter the password, then Settings > Accounts. To reach it from other
devices, put a reverse proxy with TLS before it and name its host in `PASEO_HOSTNAMES`; see
[docker.md](public-docs/server/docker.md). Agents can do in the container whatever you let them.

## Changes

| Change                                                                                                                                          | State |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| The entries of one agent that extend it (`extends`) are its accounts: the model picker lists each agent once, with the account beside the model | done  |
| An account's chats go by its agent's name (its icon is Paseo's own since 0.23)                                                                  | done  |
| Settings > Providers lists each agent once, with its accounts below it, in the order the user drags them into                                   | done  |
| An account or agent chosen in a chat is what the next new tab starts with                                                                       | done  |
| Import session lists each chat once, also with several accounts                                                                                 | done  |
| Import session leaves out the summary that a chat starts with after a switch to another agent or account                                        | done  |
| The sidebar's heading is "Projects" while grouped by project, and each project has its own "+"                                                  | done  |
| The "+" of a project names it                                                                                                                   | done  |
| A workspace names its host only where that says something                                                                                       | done  |
| Questions are dialogs of the app, never the browser's box                                                                                       | done  |
| Removing a project says that its chats don't come back                                                                                          | done  |
| No "Set up worktree scripts" card                                                                                                               | done  |
| No voice buttons where the host has no voice                                                                                                    | done  |
| "Done" in Agent settings on the phone, as the main button                                                                                       | done  |
| New schedule offers "Add project" if there is none                                                                                              | done  |
| Output of a terminal can't read the clipboard                                                                                                   | done  |

## Accounts

See [docs/provider-accounts.md](docs/provider-accounts.md).

| Change                                                                                                | State   |
| ----------------------------------------------------------------------------------------------------- | ------- |
| Settings > Accounts: add, rename, sign in again and delete accounts, without a config file            | done    |
| Sign in to Claude and Codex in a dialog instead of a terminal                                         | done    |
| A missing sign-in is a sentence with a button in the chat, and the message is sent again              | done    |
| It is sent again with the agent or account chosen for the next message                                | done    |
| A new chat starts with an account that is signed in                                                   | done    |
| Providers' keys stay on the host: the app gets dots in their place                                    | done    |
| A client can leave out the accounts of a host that are kept elsewhere; nothing here does so by itself | done    |
| Add project > Clone: a name of one's own and a branch                                                 | planned |
