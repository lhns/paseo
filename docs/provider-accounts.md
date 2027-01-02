# Provider accounts

An account is a config entry that `extends` a built-in agent ([custom-providers.md](custom-providers.md#multiple-profiles-for-the-same-provider)). Settings > Accounts, the model picker and the chat write and read these entries through `provider.account.*`, so nothing of an account exists outside the daemon's config and one folder per sign-in. The agent's own sign-in is its "Default" account. It has no entry, and can be signed in to but not renamed or deleted.

**Duplicate** in Settings > Providers makes entries too, and they are accounts like the others. The difference is what they share: a folder that Paseo manages there has settings, MCP servers and chats of its own, and at most the instructions and skills of the main one. An account shares all of it, which is why it doesn't use that folder.

"Accounts" on the page Devices are something else: the people who may use the host.

`packages/server/src/server/agent/provider-accounts/` owns the entries, sign-ins and folders, `packages/protocol/src/provider-accounts.ts` what host and app must agree on, `packages/app/src/provider-accounts/` the interface.

## Keys

A key is stored in the entry's `env`, in `config.json` with mode `0600`. A client gets dots (`STORED_SECRET`) in place of every provider's variable that is named like a secret, so a key goes to the host and never comes back. Clients replace `env` whole: dots written back keep the key, and a variable left out is removed, as in the list under Settings > Providers. The "resume" command the app offers to copy lacks the key.

An entry made with **Duplicate** keeps its key in `paseo.db` instead, and "Replace key" puts it there.

A Claude key with an address of its own is set as both `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN`: gateways want one header or the other, and Claude Code sends both. A Codex key always gets `OPENAI_BASE_URL`, also for OpenAI itself, because Codex ignores `OPENAI_API_KEY` where somebody is signed in and Paseo only makes a provider of its own from an address.

## One sign-in per folder, everything else shared

Two subscriptions of one agent need two logins, but one setup. Each account's folder is `$PASEO_HOME/accounts/<entry id>/`.

|            | Claude Code                       | Codex                                                   |
| ---------- | --------------------------------- | ------------------------------------------------------- |
| Variable   | `CLAUDE_SECURESTORAGE_CONFIG_DIR` | `CODEX_HOME`                                            |
| It moves   | only the login                    | everything Codex keeps                                  |
| Shared by  | nothing to do                     | links into the default folder (`codex-home.ts`)         |
| Not shared | sign-ins to MCP servers           | sign-ins to MCP servers, Codex's own databases and logs |

`CLAUDE_CONFIG_DIR` is not used for accounts: an account made with it starts without the user's settings, `CLAUDE.md`, skills, user-level MCP servers and chats. `CLAUDE_SECURESTORAGE_CONFIG_DIR` is not documented by the vendor, and a version that doesn't know it would silently use the default login. So a new sign-in is looked for once more from an empty `CLAUDE_CONFIG_DIR`, and no account is added if it isn't found there. Claude Code writes the name of whoever used it last to `~/.claude.json`, and corrects it from the login at each start.

Chats are in the shared folders, so every account can resume and import them. Codex's `nativeSessionStoreKey` follows the link for that reason.

Windows allows links to files only with developer mode. There `config.toml`, `AGENTS.md` and the like are copies, renewed from the default folder whenever the account's Codex starts, and what Codex itself changes in them is lost. Folders are junctions, which need no privilege.

A setting that holds a login of its own, such as `env.ANTHROPIC_AUTH_TOKEN` in Claude Code's `settings.json`, is shared too and wins over each account's.

## Signing in

The host runs the vendor's own command (`claude auth login`, `codex login --device-auth`) without a terminal. The app shows its link and takes or shows its code. Rules that the vendors' behaviour forces:

- **It runs in a folder of its own**, and the login is moved or looked for afterwards. Codex deletes the login it finds before anybody has signed in, so a cancelled sign-in would sign the account out.
- **The app polls** (`sign_in.get_state`). On a phone the user leaves the app for the vendor's page, and it reconnects on return.
- **Links are checked twice** against the vendors' own sign-in pages, on the host and in the app. Output of the command is never logged or passed on otherwise.

`status` commands call an expired login signed in. The host therefore also remembers which accounts a vendor refused in a turn, until their login changes. Where a command can't tell, `signedIn` is `null` and the app claims nothing.

A new chat never starts on an account known to be signed out while its agent has another: the agent's own comes first, then the first in the list, and `null` counts as signed in. An existing chat keeps its account and says what is missing.

Running agents read a new login with their next message. The chat sends the failed one again without restarting them.

## Deleting

Deleting an account, in Accounts or in Providers, closes its running agents, which hold its key or login, runs the vendor's logout and removes the folder. The links in it are removed first, and a folder a user chose for a hand-written entry is never touched. Its chats stay, and go on once another account is chosen in them.

## Compatibility

`server_info.features.providerAccounts` gates all of it. A host without it shows no Accounts page and the picker and chat of before. So does one in `useAccountsElsewhereStore`, for a client that has another place for its accounts; nothing in Paseo itself sets that. Only `provider.account.list` needs `daemon.read`; the rest needs `daemon.manage`, which a collaborator lacks.
