import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createTempDir, removeTempDir } from "../../../test-utils/temp-dir.js";
import { createTestLogger } from "../../../test-utils/test-logger.js";
import { DaemonConfigStore, toWireDaemonConfig } from "../../daemon-config-store.js";
import type { AgentManagerEvent, AgentSubscriber } from "../agent-manager.js";
import { ProviderAccounts } from "./index.js";
import type { SignIn } from "./sign-in.js";

const CLI = fileURLToPath(new URL("./test-utils/vendor-cli.mjs", import.meta.url));

let root: string;
let home: string;
let paseoHome: string;
let store: DaemonConfigStore;
let accounts: ProviderAccounts;
let extraEnv: Record<string, string>;
let publish: AgentSubscriber;
let running: string[];
let secrets: unknown[];
let closed: string[];

const read = (...parts: string[]) => fs.readFile(path.join(...parts), "utf8");
const exists = (...parts: string[]) =>
  fs.stat(path.join(...parts)).then(
    () => true,
    () => false,
  );
const entries = () => store.get().providers as Record<string, Record<string, unknown>>;
const env = (id: string) => entries()[id]?.env as Record<string, string>;

function open(times = { lifetimeMs: 20_000, checkingMs: 10_000 }): ProviderAccounts {
  return new ProviderAccounts({
    paseoHome,
    configStore: store,
    providers: {
      refreshSettingsSnapshot: async () => undefined,
      setInstanceSecrets: async (...args) => {
        secrets.push(args);
        return {};
      },
      async resolveUsageLaunch(id: string) {
        const agent = (entries()[id]?.extends as string | undefined) ?? id;
        return {
          command: process.execPath,
          args: [CLI, agent],
          env: {
            PATH: process.env.PATH ?? "",
            HOME: home,
            VENDOR_CLI_DIR: root,
            ...extraEnv,
            ...env(id),
          },
        };
      },
    },
    agents: {
      subscribe: (callback) => {
        publish = callback;
        return () => undefined;
      },
      getAgent: (id) => ({ provider: id }) as never,
      listAgents: () => running.map((provider) => ({ id: `agent-${provider}`, provider })) as never,
      closeAgent: async (id) => void closed.push(id),
    },
    logger: createTestLogger(),
    times,
  });
}

async function until(signIn: SignIn, ...statuses: string[]) {
  await expect.poll(() => signIn.view().status, { timeout: 15_000 }).toBeOneOf(statuses);
  return signIn.view();
}

async function addClaude(label: string): Promise<string> {
  const signIn = await accounts.startSignIn({ agent: "claude", label });
  await until(signIn, "waiting");
  accounts.submitCode(signIn.id, "good#state");
  const { accountId } = await until(signIn, "done");
  return accountId!;
}

function fail(accountId: string, error: string, code?: string) {
  publish({
    type: "agent_stream",
    agentId: accountId,
    event: { type: "turn_failed", provider: accountId, error, ...(code ? { code } : {}) },
  } as AgentManagerEvent);
}

beforeEach(async () => {
  root = await createTempDir("provider-accounts-");
  home = path.join(root, "home");
  paseoHome = path.join(root, "paseo");
  extraEnv = {};
  running = [];
  secrets = [];
  closed = [];
  await fs.mkdir(path.join(home, ".claude"), { recursive: true });
  await fs.mkdir(path.join(home, ".codex"), { recursive: true });
  await fs.mkdir(paseoHome);
  store = new DaemonConfigStore(paseoHome, {
    providers: {},
    mcp: { injectIntoAgents: false },
  } as never);
  accounts = open();
});

afterEach(async () => {
  await accounts.dispose();
  await removeTempDir(root);
});

test("a key is stored on the host only", async () => {
  const id = await accounts.addKey({ agent: "claude", label: "Claude (Work)", key: "sk-1" });
  expect(env(id)).toMatchObject({ ANTHROPIC_API_KEY: "sk-1", ANTHROPIC_BASE_URL: "" });
  expect(await read(paseoHome, "config.json")).toContain("sk-1");
  if (process.platform !== "win32") {
    expect((await fs.stat(path.join(paseoHome, "config.json"))).mode & 0o077).toBe(0);
  }
  const { accounts: listed } = await accounts.list();
  expect(listed.find((account) => account.id === id)).toEqual({
    id,
    agent: "claude",
    label: "Claude (Work)",
    kind: "api_key",
    signedIn: null,
  });
  expect(JSON.stringify([listed, toWireDaemonConfig(store.get())])).not.toContain("sk-1");
});

test("a key goes to its own address, and both can be replaced", async () => {
  const id = await accounts.addKey({
    agent: "claude",
    label: "Gateway",
    key: "sk-1",
    baseUrl: "https://gateway.example.com/v1/",
  });
  expect(env(id)).toMatchObject({
    ANTHROPIC_API_KEY: "sk-1",
    ANTHROPIC_AUTH_TOKEN: "sk-1",
    ANTHROPIC_BASE_URL: "https://gateway.example.com",
  });
  await accounts.update({ accountId: id, key: "sk-2", baseUrl: null });
  expect(env(id)).toMatchObject({
    ANTHROPIC_API_KEY: "sk-2",
    ANTHROPIC_AUTH_TOKEN: "",
    ANTHROPIC_BASE_URL: "",
  });

  const codex = await accounts.addKey({ agent: "codex", label: "Key", key: "sk-3" });
  expect(env(codex).OPENAI_BASE_URL).toBe("https://api.openai.com/v1");
  const listed = (await accounts.list()).accounts.find((account) => account.id === codex);
  expect(listed).not.toHaveProperty("baseUrl");
});

test.each([
  [{ label: " " }, "invalid_name"],
  [{ label: "a\u0007b" }, "invalid_name"],
  [{ label: "x".repeat(81) }, "invalid_name"],
  [{ label: "claude" }, "name_taken"],
  [{ label: "TAKEN" }, "name_taken"],
  [{ agent: "../x" }, "not_supported"],
  [{ key: "a b" }, "invalid_key"],
  [{ baseUrl: "file:///etc" }, "invalid_address"],
  [{ baseUrl: "https://user:pw@example.com" }, "invalid_address"],
])("refuses %o", async (input, code) => {
  await accounts.addKey({ agent: "claude", label: "Taken", key: "sk" });
  const valid = { agent: "claude", label: "New", key: "sk" };
  await expect(accounts.addKey({ ...valid, ...input })).rejects.toMatchObject({ code });
  expect(Object.keys(entries())).toHaveLength(1);
});

test("a second Claude sign-in shares everything but the login", async () => {
  await fs.writeFile(path.join(home, ".claude", ".credentials.json"), "own login");
  const id = await addClaude("Claude (Work)");
  const directory = path.join(paseoHome, "accounts", id);
  expect(entries()[id]).toMatchObject({ extends: "claude", label: "Claude (Work)" });
  expect(env(id).CLAUDE_SECURESTORAGE_CONFIG_DIR).toBe(directory);
  expect(env(id)).not.toHaveProperty("CLAUDE_CONFIG_DIR");
  expect(await read(directory, ".credentials.json")).toBe("good#state");
  expect(await read(home, ".claude", ".credentials.json")).toBe("own login");
  // What else signing in writes would replace the name of the own sign-in.
  expect(await exists(home, ".claude", ".claude.json")).toBe(false);
  expect(await fs.readdir(path.join(paseoHome, "accounts"))).toEqual([id]);

  const { accounts: listed } = await accounts.list();
  expect(listed.map(({ id: listedId, signedIn }) => [listedId, signedIn])).toEqual([
    ["claude", true],
    ["codex", false],
    [id, true],
  ]);
});

test("shows only the vendor's link, and asks again for an incomplete code", async () => {
  const signIn = await accounts.startSignIn({ agent: "claude", label: "Work" });
  expect(await until(signIn, "waiting")).toEqual({
    id: signIn.id,
    agent: "claude",
    status: "waiting",
    link: "https://claude.ai/oauth/authorize?z-PLACEHOLDER",
  });
  expect(() => accounts.submitCode(signIn.id, "two\nlines")).toThrow("not a code");
  accounts.submitCode(signIn.id, "incomplete");
  expect(signIn.view()).toMatchObject({ status: "checking" });
  expect(await until(signIn, "waiting")).toMatchObject({ codeRefused: true });
  accounts.submitCode(signIn.id, "wrong#code");
  expect(await until(signIn, "failed")).toMatchObject({ error: { code: "refused" } });
  expect(entries()).toEqual({});
  expect(await fs.readdir(path.join(paseoHome, "accounts"))).toEqual([]);
});

test("a Claude Code that can't keep two sign-ins apart adds no account", async () => {
  extraEnv = { VENDOR_CLI_OLD: "1" };
  const signIn = await accounts.startSignIn({ agent: "claude", label: "Work" });
  await until(signIn, "waiting");
  accounts.submitCode(signIn.id, "good#state");
  expect(await until(signIn, "failed")).toMatchObject({ error: { code: "not_kept" } });
  expect(entries()).toEqual({});
  expect(await exists(home, ".claude", ".credentials.json")).toBe(false);
});

test("a second Codex sign-in shares everything but the login", async () => {
  await fs.writeFile(path.join(home, ".codex", "auth.json"), "own login");
  await fs.writeFile(path.join(home, ".codex", "config.toml"), "a = 1");
  const signIn = await accounts.startSignIn({ agent: "codex", label: "Work" });
  expect(await until(signIn, "waiting")).toMatchObject({
    link: "https://auth.openai.com/codex/device",
    userCode: "ABCD-12345",
  });
  await fs.writeFile(path.join(root, "approved"), "");
  const id = (await until(signIn, "done")).accountId!;
  const { CODEX_HOME: directory } = env(id);
  expect(await read(directory!, "auth.json")).toBe("new login");
  expect(await read(directory!, "config.toml")).toBe("a = 1");
  expect(await read(home, ".codex", "auth.json")).toBe("own login");
});

test("a sign-in that is given up leaves the one before it", async () => {
  await fs.writeFile(path.join(home, ".codex", "auth.json"), "own login");
  const signIn = await accounts.startSignIn({ agent: "codex", accountId: "codex" });
  await until(signIn, "waiting");
  await signIn.cancel();
  expect(signIn.view()).toMatchObject({ status: "failed", error: { code: "cancelled" } });
  expect(await read(home, ".codex", "auth.json")).toBe("own login");

  const again = await accounts.startSignIn({ agent: "codex", accountId: "codex" });
  await fs.writeFile(path.join(root, "approved"), "");
  expect(await until(again, "done")).toMatchObject({ accountId: "codex" });
  expect(await read(home, ".codex", "auth.json")).toBe("new login");
});

test("removes what a sign-in left behind when the daemon was stopped, and no account", async () => {
  const folder = (name: string) => path.join(paseoHome, "accounts", name);
  await fs.mkdir(path.join(folder("sign-in-0123456789ab"), "login"), { recursive: true });
  await fs.mkdir(folder("codex-01234567"));
  accounts = open();
  await expect
    .poll(() => fs.readdir(path.join(paseoHome, "accounts")), { timeout: 10_000 })
    .toEqual(["codex-01234567"]);
});

test("ends a sign-in nobody finishes", async () => {
  accounts = open({ lifetimeMs: 1500, checkingMs: 10_000 });
  const signIn = await accounts.startSignIn({ agent: "claude", label: "Work" });
  expect(await until(signIn, "failed")).toMatchObject({ error: { code: "timeout" } });
});

test("a refused turn counts as signed out until there is another login", async () => {
  const id = await addClaude("Work");
  const signedIn = async () =>
    (await accounts.list()).accounts.find((account) => account.id === id)?.signedIn;
  fail(id, "Overloaded");
  await expect.poll(signedIn, { timeout: 10_000 }).toBe(true);
  fail(id, "Failed to authenticate.", "authentication_failed");
  await expect.poll(signedIn, { timeout: 10_000 }).toBe(false);

  const again = await accounts.startSignIn({ agent: "claude", accountId: id });
  await until(again, "waiting");
  accounts.submitCode(again.id, "good#again");
  await until(again, "done");
  expect(await signedIn()).toBe(true);
  expect(Object.keys(entries())).toEqual([id]);
});

test("renames an account and keeps the rest of its entry", async () => {
  const id = await accounts.addKey({ agent: "codex", label: "One", key: "sk" });
  const before = env(id);
  await accounts.update({ accountId: id, label: "Two" });
  await accounts.update({ accountId: id, label: "Two" });
  expect(entries()[id]).toEqual({ extends: "codex", label: "Two", env: before });
});

test("deletes an account with its login, and never the agent's own", async () => {
  await fs.writeFile(path.join(home, ".claude", ".credentials.json"), "own login");
  await fs.writeFile(path.join(home, ".claude", ".claude.json"), "own name");
  const id = await addClaude("Work");
  const directory = path.join(paseoHome, "accounts", id);
  running = [id, "claude"];
  await accounts.delete(id);
  expect(entries()).toEqual({});
  expect(closed).toEqual([`agent-${id}`]);
  expect(await exists(directory)).toBe(false);
  expect(await read(root, "logged-out")).toBe(directory);

  await expect(accounts.delete("claude")).rejects.toMatchObject({ code: "not_found" });
  await expect(accounts.delete("constructor")).rejects.toMatchObject({ code: "not_found" });
  expect(await read(home, ".claude", ".credentials.json")).toBe("own login");
  expect(await read(home, ".claude", ".claude.json")).toBe("own name");
});

test("an account removed in Providers or from the file takes its login along", async () => {
  const id = await addClaude("Work");
  const directory = path.join(paseoHome, "accounts", id);
  running = [id];
  await store.patch({ providers: { [id]: { env: {} } } });
  expect(await exists(directory)).toBe(true);
  await store.patch({ removeProviders: [id] });
  await expect.poll(() => exists(directory), { timeout: 15_000 }).toBe(false);
  expect(closed).toEqual([`agent-${id}`]);
  expect(await read(root, "logged-out")).toBe(directory);
});

test("a replaced key keeps the variables a user added", async () => {
  const id = await accounts.addKey({ agent: "claude", label: "Key", key: "sk-1" });
  await store.patch({ providers: { [id]: { env: { ...env(id), API_TIMEOUT_MS: "9" } } } });
  await accounts.update({ accountId: id, key: "sk-2" });
  expect(env(id)).toMatchObject({ ANTHROPIC_API_KEY: "sk-2", API_TIMEOUT_MS: "9" });
});

test("a provider duplicated in Providers is an account as its settings say", async () => {
  await store.patch({
    providers: {
      keyed: {
        extends: "claude",
        label: "Keyed",
        instanceSettings: { credentialSource: "api_key", baseUrl: "https://old.example.com" },
      },
      apart: {
        extends: "codex",
        label: "Apart",
        instanceSettings: { codexHome: { mode: "managed" } },
      },
      same: { extends: "codex", label: "Same", instanceSettings: {} },
    },
  });
  const { accounts: listed } = await accounts.list();
  expect(listed.slice(2).map(({ id, kind, baseUrl }) => [id, kind, baseUrl])).toEqual([
    ["keyed", "api_key", "https://old.example.com"],
    ["apart", "subscription", undefined],
    ["same", "shared", undefined],
  ]);

  // Its key is where Paseo keeps it, not in the config.
  await accounts.update({ accountId: "keyed", key: "sk-9", baseUrl: null });
  expect(secrets).toEqual([["keyed", { apiKey: "sk-9" }]]);
  expect(entries().keyed!.instanceSettings).toEqual({ credentialSource: "api_key" });
  expect(await read(paseoHome, "config.json")).not.toContain("sk-9");
});

test("an entry written by hand loses only its entry", async () => {
  const directory = path.join(root, "chosen");
  await fs.mkdir(directory);
  await store.patch({
    providers: {
      work: { extends: "claude", label: "Hand", env: { CLAUDE_CONFIG_DIR: directory } },
      models: { extends: "claude", label: "Models" },
      other: { extends: "acp", label: "Other", command: ["x"] },
    },
  });
  const { accounts: listed } = await accounts.list();
  expect(listed.map(({ id, kind }) => [id, kind])).toEqual([
    ["claude", "own"],
    ["codex", "own"],
    ["work", "subscription"],
    ["models", "shared"],
  ]);
  await expect(
    accounts.startSignIn({ agent: "claude", accountId: "models" }),
  ).rejects.toMatchObject({ code: "not_supported" });
  await accounts.delete("work");
  expect(await exists(directory)).toBe(true);
});
