import { accountName } from "@/provider-selection/provider-accounts";
import type { ProviderEntry } from "./provider-config";

export interface ListedRow {
  id: string;
  /** The entry's own name. */
  label: string;
  entry: ProviderEntry;
}

export interface ArrangedRow extends ListedRow {
  /** The row's name: the agent's, or for a row below it the account's. */
  name: string;
  nested: boolean;
}

function arrange({ id, label, entry }: ListedRow, name: string, nested: boolean): ArrangedRow {
  return { id, label, entry, name, nested };
}

/** Each agent once, with the entries that extend it below it. Both keep the host's order. */
export function arrangeProviderList(rows: readonly ListedRow[]): ArrangedRow[] {
  const agents = new Map(rows.map((row) => [row.id, row]));
  const agentOf = (row: ListedRow) => agents.get(row.entry.extends ?? "");
  const arranged: ArrangedRow[] = [];
  for (const agent of rows) {
    if (agentOf(agent)) continue;
    arranged.push(arrange(agent, agent.label, false));
    for (const row of rows) {
      if (agentOf(row) !== agent) continue;
      arranged.push(arrange(row, accountName(row.label, agent.label), true));
    }
  }
  return arranged;
}
