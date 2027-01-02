import { dispatchComposerAgentMessage } from "@/composer/actions";
import {
  beginStagedProviderSwitch,
  captureStagedProviderSwitch,
  endStagedProviderSwitch,
  settleCommittedProviderSwitch,
  settleStagedProviderSwitch,
} from "@/composer/provider-switch/store";
import { createMessageSubmissionWriter } from "@/composer/submission/writer";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import type { UserMessageItem } from "@/types/stream";
import { normalizeAgentSnapshot } from "@/utils/agent-snapshots";

/**
 * Sends a message of the chat once more, with what was attached to it, after what it failed for
 * was put right: with the provider and model chosen for the next message, where there are such.
 */
export async function resendMessage(
  serverId: string,
  agentId: string,
  message: UserMessageItem,
): Promise<void> {
  const client = getHostRuntimeStore().getClient(serverId);
  if (!client) throw new Error("not connected");
  const agent = useSessionStore.getState().sessions[serverId]?.agents.get(agentId);
  const staged = captureStagedProviderSwitch(serverId, agentId);
  const sent = staged && staged.snapshot.provider !== agent?.provider ? staged : null;
  const images = message.images ?? [];
  if (sent) beginStagedProviderSwitch(serverId, agentId);
  try {
    await dispatchComposerAgentMessage({
      client,
      agentId,
      text: message.text,
      attachments: [],
      wire: {
        images: images.filter((image) => image.storageType !== "daemon-upload"),
        attachments: [
          ...(message.attachments ?? []),
          ...images.flatMap((image) =>
            image.storageType === "daemon-upload"
              ? [{ ...image, type: "uploaded_file" as const, role: "image" as const }]
              : [],
          ),
        ],
      },
      submission: createMessageSubmissionWriter(serverId),
      currentProvider: agent?.provider ?? null,
      currentModel: agent?.model ?? null,
      stagedProviderSwitch: sent?.snapshot,
      waitForAgentArchiveSettled: () =>
        getHostRuntimeStore().whenAgentArchiveSettled(serverId, agentId),
      onProviderSwitchCommitted: async (switched) => {
        if (switched) {
          getHostRuntimeStore().tryAcceptAgentSnapshot(
            serverId,
            normalizeAgentSnapshot(switched, serverId),
          );
        }
        if (!sent) return;
        // A failure is kept as failed startup settings, which the composer shows.
        await settleCommittedProviderSwitch({
          serverId,
          agentId,
          sentDraft: sent,
          committedProvider: switched?.provider ?? null,
          client,
        });
      },
      onProviderSwitchQueued: () => {
        if (sent) settleStagedProviderSwitch(serverId, agentId, sent);
      },
      activeTurnBehavior: "interrupt",
    });
  } finally {
    if (sent) endStagedProviderSwitch(serverId, agentId);
  }
}
