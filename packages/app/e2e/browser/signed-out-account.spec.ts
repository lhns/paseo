import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "../support/fixtures";
import { PHONE } from "../support/helpers/accounts";
import { expectComposerVisible } from "../support/helpers/composer";
import { clickNewChat, gotoWorkspace } from "../support/helpers/launcher";
import { openAgentRoute, seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { vendorCliDaemon } from "../support/helpers/vendor-cli";

const vendor = vendorCliDaemon({ signedIn: true });
const signedOutFolder = mkdtempSync(path.join(tmpdir(), "paseo-signed-out-"));
test.use({
  e2eDaemonEnvironment: vendor.environment,
  e2eDaemonConfig: {
    ...vendor.config,
    agents: {
      providers: {
        ...vendor.config.agents.providers,
        "claude-work": {
          extends: "claude",
          label: "Claude (Work)",
          env: { CLAUDE_CONFIG_DIR: signedOutFolder },
        },
      },
    },
  },
});

test("a new chat starts with an account that is signed in, and an old one keeps its own", async ({
  page,
}) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "signed-out-", title: "Seed" });
  const trigger = page.getByTestId("combined-model-selector").filter({ visible: true }).first();
  try {
    // The account used last, whose sign-in has ended since.
    await page.addInitScript(() => {
      localStorage.setItem(
        "@paseo:create-agent-preferences",
        JSON.stringify({ provider: "claude-work", providerPreferences: {} }),
      );
    });
    await gotoWorkspace(page, chat.workspaceId);
    await clickNewChat(page);
    await expectComposerVisible(page);
    await expect(trigger).toContainText("· Default");

    const agent = await chat.client.createAgent({
      provider: "claude-work",
      cwd: chat.cwd,
      workspaceId: chat.workspaceId,
      title: "Old",
      initialPrompt: "Say hello",
    });
    await openAgentRoute(page, { workspaceId: chat.workspaceId, agentId: agent.id });
    await expect(page.getByTestId("chat-sign-in-notice")).toContainText("with Work", {
      timeout: 30_000,
    });
    await expect(trigger).toContainText("· Work");
    await page.setViewportSize(PHONE);
    await expect(trigger).toContainText("· Work");
  } finally {
    await chat.cleanup();
  }
});
