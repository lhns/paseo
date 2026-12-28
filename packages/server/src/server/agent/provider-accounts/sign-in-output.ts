import {
  allowedSignInLink,
  isSignInAgent,
  type SignInAgent,
} from "@getpaseo/protocol/provider-accounts";
import stripAnsi from "strip-ansi";

// Without a terminal Claude Code asks once, and says this instead of asking again.
const INCOMPLETE = /look like the full code/;

/** What a vendor's login command has printed so far. Its output only chooses what is shown. */
export function readSignInOutput(
  agent: SignInAgent,
  output: string,
): { link?: string; userCode?: string } {
  const text = stripAnsi(output);
  // A link counts once something follows it: a read can stop in its middle.
  const link = [...text.matchAll(/https:\/\/[^\s"'<>]+(?=\s)/g)]
    .map(([found]) => allowedSignInLink(agent, found))
    .find((found) => found !== null);
  if (agent !== "codex") return link ? { link } : {};
  const codes = new Set(text.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b(?=\s)/g));
  // The link is of no use without the code, and with two there is no telling which is meant.
  if (!link || codes.size !== 1) return {};
  return { link, userCode: [...codes][0] };
}

/** Whether the command waits for another code, by what it printed since the last one. */
export function wantsAnotherCode(outputSinceCode: string): boolean {
  return INCOMPLETE.test(stripAnsi(outputSinceCode));
}

export function requireSignInAgent(agent: string): SignInAgent {
  if (!isSignInAgent(agent)) throw new Error(`No sign-in for agent: ${agent}`);
  return agent;
}
