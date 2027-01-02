import type { SignInAgent } from "@getpaseo/protocol/provider-accounts";
import { homedir } from "node:os";
import path from "node:path";

type Env = Record<string, string>;

/** What an account's entry says in its `env`, for each agent accounts can be added for. */
interface Vendor {
  signInArgs: string[];
  statusArgs: string[];
  signOutArgs: string[];
  /** Whether the status command said that somebody is signed in; null where that can't be told. */
  signedIn(result: { exitCode: number; output: string }): boolean | null;
  /** Names the folder that holds the sign-in. */
  directoryEnv: string;
  /** The setting of Paseo's own that gives an entry a folder, and a sign-in, of its own. */
  directorySetting: string;
  /** Other names that give an entry a sign-in of its own. */
  otherDirectoryEnv: string[];
  subscription(directory: string): Env;
  apiKey(key: string, baseUrl: string | null): Env;
  keyEnv: string;
  baseUrlEnv: string;
  defaultBaseUrl: string | null;
}

export const VENDORS: Record<SignInAgent, Vendor> = {
  claude: {
    signInArgs: ["auth", "login"],
    statusArgs: ["auth", "status"],
    signOutArgs: ["auth", "logout"],
    signedIn({ output }) {
      const found = /"loggedIn":\s*(true|false)/.exec(output);
      return found ? found[1] === "true" : null;
    },
    // Moves only the login. CLAUDE_CONFIG_DIR would also leave behind settings, CLAUDE.md, skills,
    // MCP servers and chats.
    directoryEnv: "CLAUDE_SECURESTORAGE_CONFIG_DIR",
    directorySetting: "configDir",
    otherDirectoryEnv: ["CLAUDE_CONFIG_DIR"],
    // Claude Code prefers any of these to a sign-in, and the daemon's environment may have them.
    subscription: (directory) => ({
      CLAUDE_SECURESTORAGE_CONFIG_DIR: directory,
      ANTHROPIC_API_KEY: "",
      ANTHROPIC_AUTH_TOKEN: "",
      ANTHROPIC_BASE_URL: "",
      CLAUDE_CODE_OAUTH_TOKEN: "",
    }),
    apiKey: (key, baseUrl) => ({
      ANTHROPIC_API_KEY: key,
      // Other servers want the key as one header or the other; with both set both are sent.
      ANTHROPIC_AUTH_TOKEN: baseUrl ? key : "",
      // Claude Code adds the version itself.
      ANTHROPIC_BASE_URL: baseUrl?.replace(/\/v1$/, "") ?? "",
      CLAUDE_CODE_OAUTH_TOKEN: "",
    }),
    keyEnv: "ANTHROPIC_API_KEY",
    baseUrlEnv: "ANTHROPIC_BASE_URL",
    defaultBaseUrl: null,
  },
  codex: {
    signInArgs: ["login", "--device-auth"],
    statusArgs: ["login", "status"],
    signOutArgs: ["logout"],
    signedIn({ exitCode, output }) {
      if (exitCode === 0) return true;
      return /Not logged in/.test(output) ? false : null;
    },
    directoryEnv: "CODEX_HOME",
    directorySetting: "codexHome",
    otherDirectoryEnv: [],
    subscription: (directory) => ({ CODEX_HOME: directory }),
    // Codex takes a key from the environment only for a provider of its own, which Paseo makes
    // of the address. Without one it would use the agent's own sign-in.
    apiKey: (key, baseUrl) => ({
      OPENAI_API_KEY: key,
      OPENAI_BASE_URL: baseUrl ?? "https://api.openai.com/v1",
    }),
    keyEnv: "OPENAI_API_KEY",
    baseUrlEnv: "OPENAI_BASE_URL",
    defaultBaseUrl: "https://api.openai.com/v1",
  },
};

const CLAUDE_CREDENTIAL_ENV = new Set([
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "CLAUDE_CODE_OAUTH_TOKEN",
]);

/** The environment without what would stand in for a sign-in. */
export function withoutCredentials(env: Env): Env {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !CLAUDE_CREDENTIAL_ENV.has(name)),
  );
}

export function codexHomeOf(env: Env): string {
  return env.CODEX_HOME || path.join(env.HOME || env.USERPROFILE || homedir(), ".codex");
}

/** The file a login is kept in, where it is one. */
export function loginFile(agent: string, env: Env): string | null {
  if (agent === "codex") return path.join(codexHomeOf(env), "auth.json");
  if (agent !== "claude") return null;
  const directory =
    env.CLAUDE_SECURESTORAGE_CONFIG_DIR ||
    env.CLAUDE_CONFIG_DIR ||
    path.join(env.HOME || env.USERPROFILE || homedir(), ".claude");
  return path.join(directory, ".credentials.json");
}

/** An address a key may be sent to, without a slash at its end, or null. */
export function readBaseUrl(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text.trim());
  } catch {
    return null;
  }
  const plain = !url.username && !url.password && !url.search && !url.hash;
  if (!plain || (url.protocol !== "https:" && url.protocol !== "http:")) return null;
  return url.href.replace(/\/+$/, "");
}
