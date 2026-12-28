import { dispatchComposerAgentMessage } from "@/composer/actions";
import { createMessageSubmissionWriter } from "@/composer/submission/writer";
import { getHostRuntimeStore } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";
import type { UserMessageItem } from "@/types/stream";

/**
 * Sends a message of the chat once more, with what was attached to it, after what it failed for
 * was put right.
 */
export async function resendMessage(
  serverId: string,
  agentId: string,
  message: UserMessageItem,
): Promise<void> {
  const client = getHostRuntimeStore().getClient(serverId);
  if (!client) throw new Error("not connected");
  const agent = useSessionStore.getState().sessions[serverId]?.agents.get(agentId);
  const images = message.images ?? [];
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
    waitForAgentArchiveSettled: () =>
      getHostRuntimeStore().whenAgentArchiveSettled(serverId, agentId),
  });
}
