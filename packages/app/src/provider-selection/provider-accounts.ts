import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import type { ProviderAccount as WireProviderAccount } from "@getpaseo/protocol/provider-accounts";
import { AGENT_PROVIDER_DEFINITIONS } from "@getpaseo/protocol/provider-manifest";
import { i18n } from "@/i18n/i18next";
import type {
  ProviderAccount,
  ProviderModelSelection,
  ProviderSelectorProvider,
} from "./provider-selection";

/**
 * A configured provider entry that extends a built-in agent is an account of that agent; the
 * agent's own entry is its default account. Selection stays by entry: grouping only changes how
 * entries are listed and named.
 */

/** The agent's name, from its own entry where that is listed. */
function agentName(
  agentId: string,
  providers: readonly Pick<ProviderSelectorProvider, "id" | "label">[],
): string {
  return (
    providers.find((provider) => provider.id === agentId)?.label ??
    AGENT_PROVIDER_DEFINITIONS.find((definition) => definition.id === agentId)?.label ??
    agentId
  );
}

/** An entry's label without the agent's name where it only repeats it: "Claude (Work)" is "Work". */
export function accountName(label: string, agent: string): string {
  if (label.trim() === agent) return i18n.t("providerSelection.defaultAccount");
  if (!label.startsWith(agent)) return label;
  const rest = label.slice(agent.length);
  const match = /^\s*\((.+)\)\s*$/.exec(rest) ?? /^\s*[-–—:·|]\s*(.+)$/.exec(rest);
  return match?.[1]?.trim() ?? label;
}

function combineSelections(accounts: readonly ProviderAccount[]): ProviderModelSelection {
  const selections = accounts.map((account) => account.provider.modelSelection);
  const rows = selections.flatMap((selection) =>
    selection.kind === "models" ? selection.rows : [],
  );
  if (rows.length > 0) return { kind: "models", rows };
  return selections.find((selection) => selection.kind === "loading") ?? selections[0]!;
}

function toAgentProvider(
  agentId: string,
  members: readonly ProviderSelectorProvider[],
): ProviderSelectorProvider {
  const agent = agentName(agentId, members);
  const accounts = members.map((member): ProviderAccount => {
    const name = accountName(member.label, agent);
    const label = `${agent} · ${name}`;
    const selection = member.modelSelection;
    return {
      name,
      provider: {
        ...member,
        label,
        modelSelection:
          selection.kind === "models"
            ? {
                kind: "models",
                rows: selection.rows.map((row) => ({ ...row, providerLabel: label })),
              }
            : selection,
      },
    };
  });
  return { id: agentId, label: agent, accounts, modelSelection: combineSelections(accounts) };
}

/**
 * One provider per agent, where the agent's first entry stood. An agent with a single entry
 * stays that entry.
 */
export function groupProviderAccounts(
  providers: readonly ProviderSelectorProvider[],
): ProviderSelectorProvider[] {
  const byAgent = new Map<string, ProviderSelectorProvider[]>();
  for (const provider of providers) {
    const agentId = provider.accountOf ?? provider.id;
    const members = byAgent.get(agentId);
    if (members) members.push(provider);
    else byAgent.set(agentId, [provider]);
  }
  return [...byAgent].map(([agentId, members]) => {
    if (members.length === 1) return members[0]!;
    // The default account leads.
    const own = members.filter((member) => member.id === agentId);
    return toAgentProvider(agentId, [...own, ...members.filter((m) => m.id !== agentId)]);
  });
}

/** Whether this listed provider is, or holds, the entry. */
export function listsEntry(provider: ProviderSelectorProvider, entryId: string): boolean {
  return provider.accounts
    ? provider.accounts.some((account) => account.provider.id === entryId)
    : provider.id === entryId;
}

/** The entries behind the listed providers, each with its own models. */
export function listedEntries(
  providers: readonly ProviderSelectorProvider[],
): ProviderSelectorProvider[] {
  return providers.flatMap((provider) =>
    provider.accounts ? provider.accounts.map((account) => account.provider) : [provider],
  );
}

/** The account a listed agent shows: the one asked for, else the selected one, else a usable one. */
export function shownAccount(
  accounts: readonly ProviderAccount[],
  requestedId: string | undefined,
  selectedId: string,
): ProviderAccount {
  const byId = (id: string | undefined) => accounts.find((account) => account.provider.id === id);
  return (
    byId(requestedId) ??
    byId(selectedId) ??
    accounts.find((account) => account.provider.modelSelection.kind === "models") ??
    accounts[0]!
  );
}

/**
 * What choosing an account selects while its agent is the one in use: the same model where the
 * account has it, else the account's default. Null where there is nothing to switch.
 */
export function pickAccountModel(
  accounts: readonly ProviderAccount[],
  accountId: string,
  selected: { provider: string; model: string },
): { provider: string; modelId: string } | null {
  if (accountId === selected.provider) return null;
  if (!accounts.some((account) => account.provider.id === selected.provider)) return null;
  const selection = accounts.find((account) => account.provider.id === accountId)?.provider
    .modelSelection;
  if (selection?.kind !== "models") return null;
  const row =
    selection.rows.find((entry) => entry.modelId === selected.model) ??
    selection.rows.find((entry) => entry.isDefault) ??
    selection.rows[0];
  return row ? { provider: row.provider, modelId: row.modelId } : null;
}

/** As `selectedAccountName`, from the host's entries alone, for a picker that isn't built yet. */
export function entryAccountName(
  entries: readonly ProviderSnapshotEntry[] | undefined,
  selectedProvider: string,
): string | null {
  const selected = entries?.find((entry) => entry.provider === selectedProvider);
  if (!entries || !selected) return null;
  const agentId = selected.extends ?? selectedProvider;
  const members = entries.filter(
    (entry) =>
      (entry.extends ?? entry.provider) === agentId &&
      (entry === selected || (entry.enabled && entry.status !== "unavailable")),
  );
  if (members.length < 2) return null;
  const labels = members.map(({ provider, label }) => ({ id: provider, label: label ?? provider }));
  return accountName(selected.label ?? selectedProvider, agentName(agentId, labels));
}

/** The selected entry's account name, where its agent has more than one to tell apart. */
export function selectedAccountName(
  providers: readonly ProviderSelectorProvider[],
  selectedProvider: string,
): string | null {
  const agent = groupProviderAccounts(providers).find((provider) =>
    listsEntry(provider, selectedProvider),
  );
  return agent?.accounts?.find((account) => account.provider.id === selectedProvider)?.name ?? null;
}

/**
 * For each account that is known to be signed out, the one a new chat of its agent starts with
 * instead: the agent's own, else the first in the list. One the host can't tell about counts as
 * signed in. Without such an account there is no entry.
 */
export function replaceSignedOutAccounts(
  accounts: readonly WireProviderAccount[],
  canStart: (accountId: string) => boolean,
): ReadonlyMap<string, string> {
  const replacements = new Map<string, string>();
  for (const { id, agent, signedIn } of accounts) {
    if (signedIn !== false) continue;
    const usable = accounts.filter(
      (other) => other.agent === agent && other.signedIn !== false && canStart(other.id),
    );
    const next = usable.find((other) => other.id === agent) ?? usable[0];
    if (next) replacements.set(id, next.id);
  }
  return replacements;
}
