import { useStore } from "zustand";
import { useShallow } from "zustand/shallow";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n/i18next";
import { useProviderIcon } from "@/components/provider-icons";
import { AGENT_PROVIDER_DEFINITIONS } from "@getpaseo/protocol/provider-manifest";
import { providerSnapshotIcons } from "@/data/provider-icons";
import type { PanelDescriptor } from "@/panels/panel-registry";
import { resolveAgentLabel } from "@/panels/tab-labels";
import { useSessionStore, selectAgentTurnPresentation, type Agent } from "@/stores/session-store";
import { countedBackgroundWork } from "@getpaseo/protocol/agent-state-bucket";
import { deriveSidebarStateBucket } from "@/utils/sidebar-agent-state";

export { resolveAgentLabel };

/** The agent that an entry of the host is an account of; undefined for an agent's own entry. */
export function useAccountOf(serverId: string, provider: string): string | undefined {
  return useStore(providerSnapshotIcons, (state) => {
    const icon = state.get(serverId)?.get(provider);
    return typeof icon === "object" ? icon.extends : undefined;
  });
}

export function formatProviderLabel(provider: Agent["provider"], accountOf?: string): string {
  if (!provider) {
    return "Agent";
  }
  // An account's chats go by their agent's name, not one made from the entry's id.
  const agent = AGENT_PROVIDER_DEFINITIONS.find((definition) => definition.id === accountOf);
  if (agent) return agent.label;
  return provider
    .split(/[-_\s]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

type SessionAgents = ReturnType<typeof useSessionStore.getState>["sessions"][string];

function findAgent(session: SessionAgents | undefined, agentId: string): Agent | null {
  return session?.agents?.get(agentId) ?? session?.agentDetails?.get(agentId) ?? null;
}

export function useAgentDescriptor(
  target: { kind: "agent"; agentId: string },
  context: { serverId: string },
): PanelDescriptor {
  useTranslation();
  const descriptorState = useSessionStore(
    useShallow((state) => {
      const session = state.sessions[context.serverId];
      const agent = findAgent(session, target.agentId);
      return {
        provider: agent?.provider ?? "codex",
        title: agent?.title ?? null,
        status: agent?.status ?? null,
        backgroundWork: agent?.backgroundWork,
        waitingOn: agent?.waitingOn,
        pendingPermissionCount: agent?.pendingPermissions.length ?? 0,
        requiresAttention: agent?.requiresAttention ?? false,
        attentionReason: agent?.attentionReason ?? null,
        isTurnActive: selectAgentTurnPresentation(session, target.agentId).isActive,
      };
    }),
  );
  const icon = useProviderIcon(descriptorState.provider, context.serverId);
  const accountOf = useAccountOf(context.serverId, descriptorState.provider);
  return buildAgentDescriptor({ ...descriptorState, accountOf, icon });
}

/**
 * What a waiting agent waits on. It counts its own running background work plus the agents it
 * awaits, so with none of the first running, it is waiting on agents.
 */
function describeWaiting(backgroundWork: Agent["backgroundWork"]): string {
  return countedBackgroundWork(backgroundWork) > 0
    ? i18n.t("message.backgroundWork.running")
    : i18n.t("message.waitingOnAgents");
}

export function buildAgentDescriptor(input: {
  provider: Agent["provider"];
  /** The agent whose account `provider` is, if it is one. */
  accountOf?: string;
  title: string | null;
  status: Agent["status"] | null;
  backgroundWork?: Agent["backgroundWork"];
  waitingOn?: Agent["waitingOn"];
  pendingPermissionCount: number;
  requiresAttention: boolean;
  attentionReason: Agent["attentionReason"];
  isTurnActive: boolean;
  icon: PanelDescriptor["icon"];
}): PanelDescriptor {
  const provider = input.provider;
  const label = resolveAgentLabel(input.title);
  const statusBucket = input.status
    ? deriveSidebarStateBucket({
        status: input.isTurnActive ? "running" : input.status,
        backgroundWork: input.backgroundWork,
        waitingOn: input.waitingOn,
        pendingPermissionCount: input.pendingPermissionCount,
        requiresAttention: input.requiresAttention,
        attentionReason: input.attentionReason,
      })
    : null;

  return {
    label: label ?? "",
    subtitle:
      statusBucket === "waiting"
        ? describeWaiting(input.backgroundWork)
        : `${formatProviderLabel(provider, input.accountOf)} agent`,
    tooltip: label ?? `${formatProviderLabel(provider, input.accountOf)} agent`,
    titleState: label ? "ready" : "loading",
    icon: input.icon,
    statusBucket,
  };
}
