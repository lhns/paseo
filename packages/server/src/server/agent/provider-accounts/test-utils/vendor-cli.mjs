// Stands in for `claude` and `codex`: prints what the real ones print (2.1.358 and 0.180.0), and
// keeps a login where they do. A test looks and answers in VENDOR_CLI_DIR.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const [vendor, ...args] = process.argv.slice(2);
const command = args.join(" ");
const { env } = process;
const home = env.HOME;

function claude() {
  const config = env.CLAUDE_CONFIG_DIR || path.join(home, ".claude");
  // An older version doesn't know the variable.
  const store = (!env.VENDOR_CLI_OLD && env.CLAUDE_SECURESTORAGE_CONFIG_DIR) || config;
  const file = path.join(store, ".credentials.json");
  if (command === "auth status") {
    const loggedIn = fs.existsSync(file) || Boolean(env.ANTHROPIC_API_KEY);
    console.log(JSON.stringify({ loggedIn, authMethod: loggedIn ? "claude.ai" : "none" }, null, 2));
    process.exit(loggedIn ? 0 : 1);
  }
  if (command === "auth logout") {
    fs.rmSync(file, { force: true });
    fs.rmSync(path.join(config, ".claude.json"), { force: true });
    fs.writeFileSync(path.join(env.VENDOR_CLI_DIR, "logged-out"), store);
    return;
  }
  if (args.includes("--version")) return console.log("2.1.358 (Claude Code)");
  if (command !== "auth login") return chat(() => fs.existsSync(file));
  process.stdout.write(
    "Opening browser to sign in…\nIf the browser didn't open, visit:\nhttps://claude.ai/oauth/authorize?z-PLACEHOLDER\nPaste code here if prompted > ",
  );
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    if (!line.includes("#")) {
      process.stdout.write(
        "That doesn't look like the full code. Copy all of it, including the # in the middle.\n",
      );
    } else if (line.startsWith("good")) {
      fs.mkdirSync(store, { recursive: true });
      fs.writeFileSync(file, line);
      fs.writeFileSync(path.join(config, ".claude.json"), "{}");
      console.log("Login successful.");
      process.exit(0);
    } else {
      console.log(
        "Couldn't log in: That code wasn't accepted. It may be incomplete, expired, already used, or from an earlier sign-in attempt. Sign in again to get a new code.",
      );
      process.exit(1);
    }
  });
}

/** A turn as Claude Code's stream has it, which fails for want of a sign-in or repeats the message. */
function chat(isLoggedIn) {
  const session_id = args[args.indexOf("--resume") + 1] || args[args.indexOf("--session-id") + 1];
  const say = (message) =>
    console.log(JSON.stringify({ session_id, uuid: randomUUID(), ...message }));
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    const message = JSON.parse(line);
    if (message.type === "control_request") {
      const { request_id } = message;
      const response = {
        commands: [],
        agents: [],
        models: [],
        account: {},
        output_style: "default",
      };
      return say({
        type: "control_response",
        response: { subtype: "success", request_id, response },
      });
    }
    if (message.type !== "user") return;
    // Read anew for each turn, as the real one does.
    const loggedIn = isLoggedIn();
    const { content } = message.message;
    const sent = typeof content === "string" ? content : content.map((part) => part.text).join("");
    const text = loggedIn ? `You said: ${sent}` : "Not logged in · Please run /login";
    say({
      type: "system",
      subtype: "init",
      cwd: process.cwd(),
      tools: [],
      mcp_servers: [],
      slash_commands: [],
      skills: [],
      plugins: [],
      model: "claude-opus-5-6",
      permissionMode: "default",
      apiKeySource: "none",
    });
    const usage = { input_tokens: 0, output_tokens: 0 };
    say({
      type: "assistant",
      parent_tool_use_id: null,
      message: {
        id: randomUUID(),
        type: "message",
        role: "assistant",
        model: loggedIn ? "claude-opus-5-6" : "<synthetic>",
        content: [{ type: "text", text }],
        stop_reason: "end_turn",
        usage,
      },
      ...(loggedIn ? {} : { error: "authentication_failed" }),
    });
    say({
      type: "result",
      subtype: "success",
      is_error: !loggedIn,
      num_turns: 1,
      duration_ms: 1,
      duration_api_ms: 0,
      total_cost_usd: 0,
      result: text,
      usage,
      modelUsage: {},
      permission_denials: [],
    });
  });
}

function codex() {
  const file = path.join(env.CODEX_HOME || path.join(home, ".codex"), "auth.json");
  if (command === "login status") {
    console.log(fs.existsSync(file) ? "Logged in using ChatGPT" : "Not logged in");
    process.exit(fs.existsSync(file) ? 0 : 1);
  }
  if (args.includes("--version")) return console.log("codex-cli 0.180.0");
  if (command !== "logout" && command !== "login --device-auth") process.exit(1);
  // As the real one does, before anybody has signed in again.
  fs.rmSync(file, { force: true });
  if (command === "logout") return;
  process.stdout.write(`
Welcome to Codex [v\x1b[90m0.180.0\x1b[0m]
\x1b[90mOpenAI's command-line coding agent\x1b[0m

Follow these steps to sign in with ChatGPT using device code authorization:

1. Open this link in your browser and sign in to your account
   \x1b[94mhttps://auth.openai.com/codex/device\x1b[0m

2. Enter this one-time code \x1b[90m(expires in 15 minutes)\x1b[0m
   \x1b[94mABCD-12345\x1b[0m

\x1b[90mContinue only if you started this login in Codex. If a website or another person gave you this code, cancel.\x1b[0m

`);
  setInterval(() => {
    const approved = path.join(env.VENDOR_CLI_DIR, "approved");
    if (!fs.existsSync(approved)) return;
    fs.rmSync(approved);
    fs.writeFileSync(file, "new login");
    console.log("Successfully logged in");
    process.exit(0);
  }, 20);
}

if (vendor === "claude") claude();
else codex();
