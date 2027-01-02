import { AGENT_PROVIDER_DEFINITIONS } from "@getpaseo/protocol/provider-manifest";
import { accountName } from "@/provider-selection/provider-accounts";

/** The agent's name as Paseo shows it, such as "Claude". */
export function agentLabel(agent: string): string {
  return AGENT_PROVIDER_DEFINITIONS.find((known) => known.id === agent)?.label ?? agent;
}

/** Whom one signs in to, as the vendor calls it. */
export function serviceName(agent: string): string {
  return agent === "codex" ? "ChatGPT" : "Claude";
}

/** What an account is called beside its agent: "Claude (Work)" is "Work". */
export function shortAccountName(account: { agent: string; label: string }): string {
  return accountName(account.label, agentLabel(account.agent));
}

/** The entry's label for a name, which also says where the agent isn't beside it whose it is. */
export function accountLabel(agent: string, name: string): string {
  return `${agentLabel(agent)} (${name.trim()})`;
}
