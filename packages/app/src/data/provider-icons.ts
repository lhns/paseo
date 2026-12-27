import type { ProviderSnapshotEntry } from "@getpaseo/protocol/agent-types";
import { createStore } from "zustand/vanilla";

export const providerSnapshotIcons = createStore<ReadonlyMap<string, ReadonlyMap<string, string>>>(
  () => new Map(),
);

/** By host, the agent that each account's entry belongs to; its icon and name are the agent's. */
export const providerSnapshotAgents = createStore<ReadonlyMap<string, ReadonlyMap<string, string>>>(
  () => new Map(),
);

export function replaceProviderSnapshotIcons(
  serverId: string,
  entries: readonly Pick<ProviderSnapshotEntry, "provider" | "iconSvg" | "extends">[],
): void {
  const agents = new Map<string, string>();
  for (const entry of entries) {
    if (entry.extends) agents.set(entry.provider, entry.extends);
  }
  providerSnapshotAgents.setState((previous) => new Map(previous).set(serverId, agents), true);

  const icons = new Map<string, string>();
  for (const entry of entries) {
    if (entry.iconSvg) icons.set(entry.provider, entry.iconSvg);
  }
  providerSnapshotIcons.setState((previous) => new Map(previous).set(serverId, icons), true);
}
