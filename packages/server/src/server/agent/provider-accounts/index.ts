import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { AGENT_PROVIDER_DEFINITIONS } from "@getpaseo/protocol/provider-manifest";
import {
  isSignInAgent,
  isSignInError,
  readPastedSecret,
  SIGN_IN_AGENTS,
  type ProviderAccount,
  type SignInAgent,
} from "@getpaseo/protocol/provider-accounts";
import { ProviderOverrideSchema, type ProviderOverride } from "@getpaseo/protocol/provider-config";
import type pino from "pino";
import { findExecutable } from "../../../executable-resolution/executable-resolution.js";
import { execCommand, spawnProcess } from "../../../utils/spawn.js";
import type { DaemonConfigStore } from "../../daemon-config-store.js";
import { ensurePrivateDirectory } from "../../private-files.js";
import type { AgentManager } from "../agent-manager.js";
import type { ProviderSnapshotManager } from "../provider-snapshot-manager.js";
import { findDefaultCodexBinary } from "../providers/codex-app-server-agent.js";
import { createCodexAccountHome, removeAccountDirectory } from "./codex-home.js";
import { AccountError, SignIn, SIGN_IN_TIMES, type SignInTimes } from "./sign-in.js";
import { codexHomeOf, loginFile, readBaseUrl, VENDORS, withoutCredentials } from "./vendors.js";

const STATUS_TTL_MS = 60_000;
const STATUS_TIMEOUT_MS = 20_000;
const REFUSAL_TTL_MS = 10 * 60_000;
/** How long an ended sign-in can still be asked about. */
const KEEP_ENDED_MS = 5 * 60_000;
const MAX_SIGN_INS = 4;
const WORK_PREFIX = "sign-in-";

interface Launch {
  command: string;
  args: string[];
  env: Record<string, string>;
}

export interface ProviderAccountsOptions {
  paseoHome: string;
  configStore: Pick<DaemonConfigStore, "get" | "patch" | "onApply" | "onChange">;
  providers: Pick<
    ProviderSnapshotManager,
    "resolveUsageLaunch" | "refreshSettingsSnapshot" | "setInstanceSecrets"
  >;
  agents: Pick<AgentManager, "subscribe" | "getAgent" | "listAgents" | "closeAgent">;
  logger: Pick<pino.Logger, "warn">;
  times?: SignInTimes;
}

/** What an entry is as an account. Entries that extend nothing built in are none. */
type Entry = ProviderOverride & { extends: string };

function readEntry(id: string, value: unknown): Entry | null {
  const entry = ProviderOverrideSchema.strip().safeParse(value);
  if (!entry.success || !entry.data.extends) return null;
  const { extends: agent } = entry.data;
  if (agent === id || !AGENT_PROVIDER_DEFINITIONS.some((known) => known.id === agent)) return null;
  return { ...entry.data, extends: agent };
}

/** An entry says it in its `env`, or as Paseo's own "Duplicate" does in its settings. */
function kindOf({
  extends: agent,
  env = {},
  instanceSettings = {},
}: Entry): ProviderAccount["kind"] {
  if (!isSignInAgent(agent)) return "shared";
  const vendor = VENDORS[agent];
  const source = instanceSettings.credentialSource;
  if (source !== undefined && source !== "cli_login") return "api_key";
  if (instanceSettings[vendor.directorySetting]) return "subscription";
  if (env[vendor.keyEnv] || (agent === "claude" && env.ANTHROPIC_AUTH_TOKEN)) return "api_key";
  const directories = [vendor.directoryEnv, ...vendor.otherDirectoryEnv];
  return directories.some((name) => env[name]) ? "subscription" : "shared";
}

/** The accounts of the agents: entries of the daemon's config, and the sign-ins behind them. */
export class ProviderAccounts {
  private readonly signIns = new Map<string, { signIn: SignIn; target: string | null }>();
  private readonly statuses = new Map<string, { at: number; signedIn: Promise<boolean | null> }>();
  /**
   * Accounts whose last turn the vendor refused. Its status command calls an expired sign-in
   * signed in, so only a turn shows that it ended.
   */
  private readonly refused = new Map<string, { at: number; login: Promise<number | null> }>();
  private readonly unsubscribe: () => void;
  private readonly removals = new Map<string, Promise<void>>();

  constructor(private readonly options: ProviderAccountsOptions) {
    void this.removeLeftovers();
    let before: object = {};
    const unsubscribeApply = options.configStore.onApply((_config, previous) => {
      before = previous.providers;
      return () => undefined;
    });
    const unsubscribeChange = options.configStore.onChange(({ providers }) => {
      for (const [id, value] of Object.entries(before)) {
        if (!Object.hasOwn(providers, id)) this.followRemoval(id, readEntry(id, value));
      }
      before = {};
    });
    const unsubscribeAgents = options.agents.subscribe(
      (event) => {
        if (event.type !== "agent_stream") return;
        const { type } = event.event;
        if (type !== "turn_failed" && type !== "turn_completed") return;
        const provider = options.agents.getAgent(event.agentId)?.provider;
        if (!provider) return;
        if (event.event.type === "turn_completed") this.refused.delete(provider);
        if (event.event.type !== "turn_failed") return;
        const { error, code, diagnostic } = event.event;
        const said = [error, code ? `code: ${code}` : "", diagnostic ?? ""].join("\n");
        if (isSignInError(this.agentOf(provider), said)) this.noteRefusal(provider);
      },
      { replayState: false },
    );
    this.unsubscribe = () => {
      unsubscribeApply();
      unsubscribeChange();
      unsubscribeAgents();
    };
  }

  /** However an entry went, in Accounts, in Providers or from the file, its sign-in goes too. */
  private followRemoval(id: string, entry: Entry | null): void {
    const agent = entry?.extends;
    if (!agent || !isSignInAgent(agent)) return;
    const directory = path.join(this.root, id);
    const removal = (async () => {
      await this.closeAgentsOf(id);
      if (await fs.stat(directory).catch(() => null)) await this.removeSignIn(agent, directory);
    })()
      .catch((err: unknown) =>
        this.options.logger.warn({ err, accountId: id }, "Removing an account's folder failed"),
      )
      .finally(() => this.removals.delete(id));
    this.removals.set(id, removal);
  }

  /** Those that run would go on with its key or sign-in. */
  private async closeAgentsOf(accountId: string): Promise<void> {
    const { agents } = this.options;
    const running = agents.listAgents().filter((agent) => agent.provider === accountId);
    await Promise.all(running.map((agent) => agents.closeAgent(agent.id).catch(() => undefined)));
  }

  /** So that the vendor ends the sign-in too, and macOS forgets it. The folder goes either way. */
  private async removeSignIn(agent: SignInAgent, directory: string): Promise<void> {
    const vendor = VENDORS[agent];
    const launch = await this.launch(agent).catch(() => null);
    if (launch) {
      const env = { ...withoutCredentials(launch.env), ...vendor.subscription(directory) };
      // Claude Code also clears the name it keeps with the settings, which is the agent's own.
      if (agent === "claude") {
        env.CLAUDE_CONFIG_DIR = path.join(directory, "signed-out");
        ensurePrivateDirectory(env.CLAUDE_CONFIG_DIR);
      }
      await this.exec({ ...launch, env }, vendor.signOutArgs).catch(() => undefined);
    }
    await removeAccountDirectory(directory);
  }

  /** Folders of sign-ins that a daemon before this one didn't end may hold a login. */
  private async removeLeftovers(): Promise<void> {
    const names = await fs.readdir(this.root).catch(() => []);
    for (const name of names) {
      if (!name.startsWith(WORK_PREFIX)) continue;
      await removeAccountDirectory(path.join(this.root, name)).catch(() => undefined);
    }
  }

  async dispose(): Promise<void> {
    this.unsubscribe();
    await Promise.all([
      ...[...this.signIns.values()].map(({ signIn }) => signIn.cancel()),
      ...this.removals.values(),
    ]);
  }

  async list(options: { refresh?: boolean } = {}): Promise<{
    accounts: ProviderAccount[];
    agents: SignInAgent[];
  }> {
    if (options.refresh) this.statuses.clear();
    const agents: SignInAgent[] = [];
    const accounts: ProviderAccount[] = [];
    for (const agent of SIGN_IN_AGENTS) {
      const launch = await this.launch(agent).catch(() => null);
      if (!launch) continue;
      agents.push(agent);
      const label = AGENT_PROVIDER_DEFINITIONS.find((known) => known.id === agent)?.label ?? agent;
      accounts.push({
        id: agent,
        agent,
        label,
        kind: "own",
        signedIn: await this.signedIn(agent, agent),
      });
    }
    for (const [id, value] of Object.entries(this.options.configStore.get().providers)) {
      const entry = readEntry(id, value);
      if (entry) accounts.push(await this.describe(id, entry));
    }
    return { accounts, agents };
  }

  async addKey(input: {
    agent: string;
    label: string;
    key: string;
    baseUrl?: string;
  }): Promise<string> {
    const agent = this.requireAgent(input.agent);
    const label = this.requireNewLabel(input.label);
    const env = VENDORS[agent].apiKey(requireKey(input.key), requireBaseUrl(input.baseUrl));
    const id = newId(agent);
    await this.options.configStore.patch({ providers: { [id]: { extends: agent, label, env } } });
    return id;
  }

  async update(input: {
    accountId: string;
    label?: string;
    key?: string;
    baseUrl?: string | null;
  }): Promise<void> {
    const { accountId } = input;
    const entry = this.requireEntry(accountId);
    const change: Partial<ProviderOverride> = {};
    if (input.label !== undefined) change.label = this.requireNewLabel(input.label, accountId);
    if (input.key !== undefined) {
      if (!isSignInAgent(entry.extends) || kindOf(entry) !== "api_key") {
        throw new AccountError("not_supported", "This account has no key.");
      }
      const baseUrl = requireBaseUrl(input.baseUrl ?? undefined);
      const key = requireKey(input.key);
      const source = entry.instanceSettings?.credentialSource;
      if (source === undefined || source === "cli_login") {
        // The store replaces `env` whole, and a user may have added to it.
        change.env = { ...entry.env, ...VENDORS[entry.extends].apiKey(key, baseUrl) };
      } else {
        const { baseUrl: _replaced, ...settings } = entry.instanceSettings!;
        change.instanceSettings = { ...settings, ...(baseUrl ? { baseUrl } : {}) };
        const secret = source === "oauth_token" ? "oauthToken" : "apiKey";
        await this.options.providers.setInstanceSecrets(accountId, { [secret]: key });
      }
    }
    await this.options.configStore.patch({ providers: { [accountId]: change } });
    if (input.key !== undefined) this.refused.delete(accountId);
  }

  async delete(accountId: string): Promise<void> {
    this.requireEntry(accountId);
    await this.cancelFor(accountId);
    await this.options.configStore.patch({ removeProviders: [accountId] });
    await (this.removals.get(accountId) ?? this.closeAgentsOf(accountId));
    this.refused.delete(accountId);
    this.statuses.delete(accountId);
  }

  async startSignIn(input: { agent: string; accountId?: string; label?: string }): Promise<SignIn> {
    const agent = this.requireAgent(input.agent);
    const { accountId } = input;
    let signIn: SignIn;
    if (accountId === undefined) {
      const label = this.requireNewLabel(input.label ?? "");
      this.requireRoom();
      signIn = await this.signInToNew(agent, label);
    } else {
      if (accountId !== agent) {
        const entry = this.requireEntry(accountId);
        if (entry.extends !== agent || kindOf(entry) !== "subscription") {
          throw new AccountError("not_supported", "This account has no sign-in of its own.");
        }
      }
      await this.cancelFor(accountId);
      this.requireRoom();
      signIn = await this.signInAgain(agent, accountId);
    }
    this.signIns.set(signIn.id, { signIn, target: accountId ?? null });
    return signIn;
  }

  signIn(id: string): SignIn {
    const found = this.signIns.get(id);
    if (!found) throw new AccountError("not_found", "This sign-in has ended.");
    return found.signIn;
  }

  submitCode(id: string, text: string): SignIn {
    const signIn = this.signIn(id);
    const code = readPastedSecret(text);
    if (!code) throw new AccountError("invalid_code", "That is not a code.");
    signIn.submitCode(code);
    return signIn;
  }

  private async signInToNew(agent: SignInAgent, label: string): Promise<SignIn> {
    const vendor = VENDORS[agent];
    const id = newId(agent);
    const directory = path.join(this.root, id);
    const own = await this.requireLaunch(agent);
    if (agent === "codex") await createCodexAccountHome(directory, codexHomeOf(own.env));
    else ensurePrivateDirectory(directory);
    const env = vendor.subscription(directory);
    const launch = { ...own, env: { ...withoutCredentials(own.env), ...env } };
    return this.runSignIn(agent, launch, {
      directory,
      finish: async () => {
        await this.options.configStore.patch({
          providers: { [id]: { extends: agent, label, env } },
        });
        return id;
      },
      cleanUp: async (succeeded) => {
        if (!succeeded) await removeAccountDirectory(directory);
      },
    });
  }

  private async signInAgain(agent: SignInAgent, accountId: string): Promise<SignIn> {
    const launch = await this.requireLaunch(accountId);
    const entry = accountId === agent ? null : this.requireEntry(accountId);
    return this.runSignIn(agent, launch, {
      directory: entry ? this.managedDirectory(accountId, entry) : null,
      finish: async () => {
        for (const id of this.refused.keys()) {
          // An entry without a sign-in of its own uses the agent's.
          if (id === accountId || (accountId === agent && this.agentOf(id) === agent)) {
            this.refused.delete(id);
          }
        }
        this.statuses.delete(accountId);
        // Its models may be others now.
        void this.options.providers
          .refreshSettingsSnapshot({ providers: [accountId] })
          .catch((err: unknown) =>
            this.options.logger.warn({ err, accountId }, "Refresh after sign-in failed"),
          );
        return accountId;
      },
      cleanUp: async () => undefined,
    });
  }

  /**
   * `directory` is the account's own folder. The command runs with another one, which goes
   * afterwards: Codex deletes the login it finds as soon as it is asked for a new one, and what
   * else Claude Code writes on signing in would replace the name of the agent's own sign-in.
   */
  private runSignIn(
    agent: SignInAgent,
    launch: Launch,
    account: {
      directory: string | null;
      finish(): Promise<string>;
      cleanUp(succeeded: boolean): Promise<void>;
    },
  ): SignIn {
    const vendor = VENDORS[agent];
    const work = path.join(this.root, `${WORK_PREFIX}${randomBytes(6).toString("hex")}`);
    const separate = agent === "codex" || account.directory !== null;
    const env: Record<string, string> = withoutCredentials(launch.env);
    if (agent === "codex") env.CODEX_HOME = path.join(work, "login");
    else if (separate) env.CLAUDE_CONFIG_DIR = path.join(work, "login");
    const signIn = new SignIn(
      {
        agent,
        spawn: async () => {
          if (separate) ensurePrivateDirectory(path.join(work, "login"));
          return spawnProcess(launch.command, [...launch.args, ...vendor.signInArgs], {
            baseEnv: env,
            cwd: this.options.paseoHome,
            stdio: ["pipe", "pipe", "pipe"],
          });
        },
        finish: async () => {
          if (agent === "codex") {
            await moveLogin(path.join(work, "login"), codexHomeOf(launch.env));
          }
          await this.verify(agent, launch, separate ? work : null);
          return account.finish();
        },
        cleanUp: async (succeeded) => {
          await account.cleanUp(succeeded);
          await fs.rm(work, { recursive: true, force: true, maxRetries: 3 });
        },
        onEnd: () => {
          setTimeout(() => this.signIns.delete(signIn.id), KEEP_ENDED_MS).unref();
        },
      },
      this.options.times ?? SIGN_IN_TIMES,
    );
    return signIn;
  }

  /**
   * Looks from yet another folder: an older Claude Code doesn't know the variable that moves only
   * the login, and its account would silently use the agent's own sign-in.
   */
  private async verify(agent: SignInAgent, launch: Launch, work: string | null): Promise<void> {
    const env = { ...withoutCredentials(launch.env) };
    if (agent === "claude" && work) {
      env.CLAUDE_CONFIG_DIR = path.join(work, "check");
      ensurePrivateDirectory(env.CLAUDE_CONFIG_DIR);
    }
    const found = await this.status(agent, { ...launch, env });
    if (found) return;
    throw new AccountError(
      "not_kept",
      "The sign-in worked, but this version of the agent doesn't keep it apart. Update the agent.",
    );
  }

  private async describe(id: string, entry: Entry): Promise<ProviderAccount> {
    const agent = entry.extends;
    const env = entry.env ?? {};
    const kind = kindOf(entry);
    const account = { id, agent, label: entry.label ?? id, kind };
    if (!isSignInAgent(agent) || entry.enabled === false) return { ...account, signedIn: null };
    if (kind === "api_key") {
      const { baseUrlEnv, defaultBaseUrl } = VENDORS[agent];
      const setting = entry.instanceSettings?.baseUrl;
      const baseUrl = readBaseUrl(env[baseUrlEnv] || (typeof setting === "string" ? setting : ""));
      return {
        ...account,
        ...(baseUrl && baseUrl !== defaultBaseUrl ? { baseUrl } : {}),
        // Only a refused turn says something about a key.
        signedIn: (await this.isRefused(id)) ? false : null,
      };
    }
    const signedIn = await this.signedIn(kind === "shared" ? agent : id, agent);
    return { ...account, signedIn: (await this.isRefused(id)) ? false : signedIn };
  }

  private async signedIn(id: string, agent: SignInAgent): Promise<boolean | null> {
    if (await this.isRefused(id)) return false;
    let known = this.statuses.get(id);
    if (!known || Date.now() - known.at > STATUS_TTL_MS) {
      const signedIn = this.launch(id)
        .then((launch) => (launch ? this.status(agent, launch) : null))
        .catch(() => null);
      known = { at: Date.now(), signedIn };
      this.statuses.set(id, known);
    }
    return known.signedIn;
  }

  private noteRefusal(id: string): void {
    // At once: the chat asks as soon as it shows the failed turn.
    this.refused.set(id, { at: Date.now(), login: this.loginChanged(id) });
  }

  /** Until the login is another one, such as after signing in in a terminal. */
  private async isRefused(id: string): Promise<boolean> {
    const refusal = this.refused.get(id);
    if (!refusal) return false;
    const changed = await this.loginChanged(id);
    // macOS keeps Claude's logins where no time can be read.
    const over =
      changed === null
        ? Date.now() - refusal.at > REFUSAL_TTL_MS
        : changed !== (await refusal.login);
    if (over) this.refused.delete(id);
    return !over;
  }

  private async loginChanged(id: string): Promise<number | null> {
    const launch = await this.launch(id).catch(() => null);
    if (!launch) return null;
    const file = loginFile(this.agentOf(id), launch.env);
    const stat = file ? await fs.stat(file).catch(() => null) : null;
    return stat?.mtimeMs ?? null;
  }

  private async status(agent: SignInAgent, launch: Launch): Promise<boolean | null> {
    const vendor = VENDORS[agent];
    const result = await this.exec(launch, vendor.statusArgs);
    const signedIn = vendor.signedIn(result);
    if (signedIn !== false) return signedIn;
    // Another server may take its users another way.
    if (agent === "claude") return launch.env.ANTHROPIC_BASE_URL ? null : false;
    // Codex set up for another server may need no sign-in.
    const config = path.join(codexHomeOf(launch.env), "config.toml");
    const text = await fs.readFile(config, "utf8").catch(() => "");
    return /^\s*model_provider\s*=/m.test(text) ? null : false;
  }

  private async exec(
    launch: Launch,
    args: string[],
  ): Promise<{ exitCode: number; output: string }> {
    try {
      const { stdout, stderr } = await execCommand(launch.command, [...launch.args, ...args], {
        baseEnv: launch.env,
        cwd: this.options.paseoHome,
        timeout: STATUS_TIMEOUT_MS,
      });
      return { exitCode: 0, output: stdout + stderr };
    } catch (error) {
      const failed = error as { code?: unknown; stdout?: unknown; stderr?: unknown };
      if (typeof failed.code !== "number") throw error;
      return { exitCode: failed.code, output: `${failed.stdout ?? ""}${failed.stderr ?? ""}` };
    }
  }

  private get root(): string {
    return path.join(this.options.paseoHome, "accounts");
  }

  /** The folder made here for the account. One a user chose for an entry is never deleted. */
  private managedDirectory(id: string, entry: ProviderOverride): string | null {
    if (!entry.extends || !isSignInAgent(entry.extends)) return null;
    const directory = path.join(this.root, id);
    return entry.env?.[VENDORS[entry.extends].directoryEnv] === directory ? directory : null;
  }

  private agentOf(id: string): string {
    return readEntry(id, this.options.configStore.get().providers[id])?.extends ?? id;
  }

  /** Null where the agent isn't there. Finds the very program that the agent's chats run. */
  private async launch(id: string): Promise<Launch | null> {
    const launch = await this.options.providers.resolveUsageLaunch(id);
    if (!launch) return null;
    const { command } = launch;
    const found = await (command === "codex" ? findDefaultCodexBinary() : findExecutable(command));
    return found ? { ...launch, command: found } : null;
  }

  private async requireLaunch(id: string): Promise<Launch> {
    const launch = await this.launch(id);
    if (launch) return launch;
    throw new AccountError("agent_unavailable", "The agent isn't enabled on this host.");
  }

  private requireAgent(agent: string): SignInAgent {
    if (isSignInAgent(agent)) return agent;
    throw new AccountError("not_supported", "No accounts can be added for this agent.");
  }

  private requireEntry(id: string): Entry {
    const providers = this.options.configStore.get().providers;
    const entry = Object.hasOwn(providers, id) ? readEntry(id, providers[id]) : null;
    if (entry) return entry;
    throw new AccountError("not_found", "There is no such account.");
  }

  private requireNewLabel(text: string, ownId?: string): string {
    const label = text.trim();
    if (!label || label.length > 80 || /\p{Cc}/u.test(label)) {
      throw new AccountError("invalid_name", "Enter a name of up to 80 characters.");
    }
    const same = (other: string | undefined) => other?.toLowerCase() === label.toLowerCase();
    const taken =
      AGENT_PROVIDER_DEFINITIONS.some((agent) => same(agent.label)) ||
      Object.entries(this.options.configStore.get().providers).some(
        ([id, value]) => id !== ownId && same(readEntry(id, value)?.label),
      );
    if (taken) throw new AccountError("name_taken", "There is already an account of this name.");
    return label;
  }

  private requireRoom(): void {
    const running = [...this.signIns.values()].filter(({ signIn }) => !signIn.ended);
    if (running.length < MAX_SIGN_INS) return;
    throw new AccountError("busy", "Too many sign-ins are running. Try again in a few minutes.");
  }

  private async cancelFor(accountId: string): Promise<void> {
    for (const { signIn, target } of this.signIns.values()) {
      if (target === accountId && !signIn.ended) await signIn.cancel();
    }
  }
}

function newId(agent: SignInAgent): string {
  return `${agent}-${randomBytes(4).toString("hex")}`;
}

function requireKey(text: string): string {
  const key = readPastedSecret(text);
  if (key) return key;
  throw new AccountError("invalid_key", "That is not a key.");
}

function requireBaseUrl(text: string | undefined): string | null {
  if (!text?.trim()) return null;
  const baseUrl = readBaseUrl(text);
  if (baseUrl) return baseUrl;
  throw new AccountError("invalid_address", "Enter an address such as https://example.com.");
}

async function moveLogin(from: string, to: string): Promise<void> {
  await fs.mkdir(to, { recursive: true, mode: 0o700 });
  const next = path.join(to, `.auth.json.${randomBytes(6).toString("hex")}`);
  try {
    await fs.copyFile(path.join(from, "auth.json"), next);
    await fs.chmod(next, 0o600).catch(() => undefined);
    await fs.rename(next, path.join(to, "auth.json"));
  } catch {
    await fs.rm(next, { force: true });
    throw new AccountError("not_kept", "The sign-in worked, but couldn't be saved.");
  }
}
