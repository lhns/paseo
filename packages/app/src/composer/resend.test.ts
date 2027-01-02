import { beforeEach, expect, it, vi } from "vitest";
import { dispatchComposerAgentMessage } from "@/composer/actions";
import { useStagedProviderSwitchStore } from "@/composer/provider-switch/store";
import type { UserMessageItem } from "@/types/stream";
import { resendMessage } from "./resend";

vi.mock("@/composer/actions", () => ({
  dispatchComposerAgentMessage: vi.fn(async () => undefined),
}));
vi.mock("@/composer/submission/writer", () => ({ createMessageSubmissionWriter: () => ({}) }));
vi.mock("@/runtime/host-runtime", () => ({
  getHostRuntimeStore: () => ({ getClient: () => ({}) }),
}));
vi.mock("@/stores/session-store", () => ({
  useSessionStore: {
    getState: () => ({
      sessions: { host: { agents: new Map([["agent", { provider: "claude", model: "opus" }]]) } },
    }),
  },
}));
vi.mock("@/utils/agent-snapshots", () => ({ normalizeAgentSnapshot: vi.fn() }));

const message = {
  kind: "user_message",
  id: "message",
  text: "again",
  timestamp: new Date(0),
} as UserMessageItem;

function choose(provider: string): void {
  useStagedProviderSwitchStore.getState().stage("host", "agent", {
    provider,
    model: "opus",
    modeId: null,
    thinkingOptionId: null,
    providerOptions: {},
  });
}

beforeEach(() => {
  vi.mocked(dispatchComposerAgentMessage).mockClear();
  useStagedProviderSwitchStore.getState().clearForServer("host");
});

it("sends a message again with the account chosen for the next one", async () => {
  choose("claude-work");
  await resendMessage("host", "agent", message);
  expect(vi.mocked(dispatchComposerAgentMessage).mock.calls[0]?.[0]).toMatchObject({
    text: "again",
    currentProvider: "claude",
    stagedProviderSwitch: { provider: "claude-work", model: "opus" },
  });
  expect(useStagedProviderSwitchStore.getState().inFlightByKey.size).toBe(0);
});

it("stays with the chat's own where nothing else is chosen", async () => {
  choose("claude");
  await resendMessage("host", "agent", message);
  const sent = vi.mocked(dispatchComposerAgentMessage).mock.calls[0]?.[0];
  expect(sent?.stagedProviderSwitch).toBeUndefined();
});
