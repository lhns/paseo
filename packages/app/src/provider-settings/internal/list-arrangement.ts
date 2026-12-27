import type { AgentProviderDefinition } from "@getpaseo/protocol/provider-manifest";
import { accountName } from "@/provider-selection/provider-accounts";
import type { ProviderEntry } from "./provider-config";

export interface ListedProviderRow {
  entry: ProviderEntry;
  /** The row's name: the agent's, or for a row below it the account's. */
  label: string;
  /** The entry's own name. */
  fullLabel: string;
  nested: boolean;
}

/**
 * Each agent once, with the entries that extend it below. Agents that can be used come first;
 * the host reports one that isn't installed, or is turned off, as unavailable.
 */
export function arrangeProviderList(
  definitions: readonly AgentProviderDefinition[],
  entries: readonly ProviderEntry[],
): ListedProviderRow[] {
  const entryById = new Map(entries.map((entry) => [entry.provider, entry]));
  const groups = new Map<string, ListedProviderRow[]>();
  const accounts: { agentId: string; row: ListedProviderRow }[] = [];
  for (const definition of definitions) {
    const entry = entryById.get(definition.id);
    if (!entry) continue;
    const row = { entry, label: definition.label, fullLabel: definition.label, nested: false };
    const agentId = entry.extends;
    if (agentId && entryById.has(agentId)) accounts.push({ agentId, row });
    else groups.set(entry.provider, [row]);
  }
  for (const { agentId, row } of accounts) {
    const group = groups.get(agentId)!;
    const label = accountName(row.fullLabel, group[0]!.fullLabel);
    group.push({ ...row, label, nested: true });
  }
  const isUnavailable = (group: ListedProviderRow[]) =>
    group.every(({ entry }) => entry.status === "unavailable");
  return [...groups.values()]
    .sort((a, b) => Number(isUnavailable(a)) - Number(isUnavailable(b)))
    .flat();
}
