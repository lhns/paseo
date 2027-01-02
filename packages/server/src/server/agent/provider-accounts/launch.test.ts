import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createTempDir, removeTempDir } from "../../../test-utils/temp-dir.js";
import { createTestLogger } from "../../../test-utils/test-logger.js";
import { openProviderInstanceTestDatabase } from "../../test-utils/provider-instance.js";
import { createProviderInstanceStorage } from "../provider-instances/index.js";
import { buildProviderRegistry } from "../provider-registry.js";
import { claudeInstanceHooks } from "../providers/claude/instance-hooks.js";
import { codexInstanceHooks } from "../providers/codex/instance-hooks.js";
import type { ProviderOverride } from "@getpaseo/protocol/provider-config";
import { VENDORS } from "./vendors.js";

/** What an account's entry says must be what its agents get, past Paseo's own instance hooks. */

let home: string;

beforeEach(async () => {
  home = await createTempDir("account-launch-");
  // The host's own, which no account may use in place of its sign-in.
  vi.stubEnv("ANTHROPIC_API_KEY", "ambient");
  vi.stubEnv("OPENAI_API_KEY", "ambient");
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDir(home);
});

async function launched(agent: string, env: ProviderOverride["env"]) {
  const registry = buildProviderRegistry(createTestLogger(), {
    builtinInstanceHooks: { claude: claudeInstanceHooks, codex: codexInstanceHooks },
    instanceStorage: createProviderInstanceStorage({
      paseoHome: home,
      database: openProviderInstanceTestDatabase(),
    }),
    providerOverrides: { work: { extends: agent, label: "Work", env } },
  });
  const { instancePort, createClient } = registry.work!;
  const client = createClient(createTestLogger());
  return {
    env: (await client.resolveUsageLaunch?.())?.env,
    signIn: await instancePort?.signInCommand(),
    store: client.nativeSessionStoreKey?.(),
  };
}

test("a Claude subscription launches with its own sign-in and the shared settings", async () => {
  const directory = path.join(home, "accounts", "work");
  const { env, signIn } = await launched("claude", VENDORS.claude.subscription(directory));
  expect(env).toMatchObject({ CLAUDE_SECURESTORAGE_CONFIG_DIR: directory, ANTHROPIC_API_KEY: "" });
  expect(env?.CLAUDE_CONFIG_DIR).toBe(process.env.CLAUDE_CONFIG_DIR);
  expect(signIn).toContain(directory);
});

test("a Codex subscription launches in its own folder", async () => {
  const directory = path.join(home, "accounts", "work");
  const { env, signIn, store } = await launched("codex", VENDORS.codex.subscription(directory));
  expect(env?.CODEX_HOME).toBe(directory);
  expect(signIn).toContain(directory);
  expect(store).toContain("work");
});

test("a key goes along with its address", async () => {
  const address = "https://gateway.example.com";
  const claude = await launched("claude", VENDORS.claude.apiKey("sk-1", address));
  expect(claude.env).toMatchObject({
    ANTHROPIC_API_KEY: "sk-1",
    ANTHROPIC_AUTH_TOKEN: "sk-1",
    ANTHROPIC_BASE_URL: address,
  });
  const codex = await launched("codex", VENDORS.codex.apiKey("sk-2", null));
  expect(codex.env).toMatchObject({
    OPENAI_API_KEY: "sk-2",
    OPENAI_BASE_URL: "https://api.openai.com/v1",
  });
});
