import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

const CLI = path.resolve(
  __dirname,
  "../../../../server/src/server/agent/provider-accounts/test-utils/vendor-cli.mjs",
);

const LOGINS = [
  [".claude", ".credentials.json"],
  [".codex", "auth.json"],
] as const;

/** A daemon whose Claude and Codex are stand-ins, which nobody but `signedIn` is signed in to. */
export function vendorCliDaemon(options: { signedIn?: boolean } = {}) {
  const directory = path.join(tmpdir(), `paseo-vendor-cli-${randomUUID()}`);
  for (const [folder, file] of LOGINS) {
    mkdirSync(path.join(directory, folder), { recursive: true });
    if (options.signedIn) writeFileSync(path.join(directory, folder, file), "made up");
  }
  const env = {
    VENDOR_CLI_DIR: directory,
    HOME: directory,
    USERPROFILE: directory,
    // The stand-in keeps logins below these, never in the runner's own folders.
    CLAUDE_CONFIG_DIR: path.join(directory, ".claude"),
    CODEX_HOME: path.join(directory, ".codex"),
  };
  const provider = (agent: string) => ({ command: [process.execPath, CLI, agent] });
  return {
    environment: env,
    config: {
      version: 1,
      agents: {
        providers: {
          claude: provider("claude"),
          codex: provider("codex"),
          copilot: { enabled: false },
          omp: { enabled: false },
          opencode: { enabled: false },
          pi: { enabled: false },
        },
      },
    },
    /** What the user does on the page of a device code. */
    approve: () => writeFileSync(path.join(directory, "approved"), ""),
  };
}
