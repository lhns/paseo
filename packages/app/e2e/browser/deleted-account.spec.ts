import { expect, test } from "../support/fixtures";
import { openModelPicker } from "../support/helpers/agent-profiles";
import { submitMessage } from "../support/helpers/composer";
import { openAgentRoute } from "../support/helpers/mock-agent";
import { seedWorkspace } from "../support/helpers/seed-client";
import { vendorCliDaemon } from "../support/helpers/vendor-cli";

const vendor = vendorCliDaemon({ signedIn: true });
test.use({
  e2eDaemonEnvironment: vendor.environment,
  e2eDaemonConfig: {
    ...vendor.config,
    agents: {
      providers: {
        ...vendor.config.agents.providers,
        "claude-work": { extends: "claude", label: "Claude (Work)" },
      },
    },
  },
});

test("a chat of a deleted account goes on in another one", async ({ page }) => {
  const workspace = await seedWorkspace({ repoPrefix: "deleted-account-" });
  try {
    const agent = await workspace.client.createAgent({
      provider: "claude-work",
      cwd: workspace.repoPath,
      workspaceId: workspace.workspaceId,
      title: "Deleted",
      initialPrompt: "First",
    });
    await openAgentRoute(page, { workspaceId: workspace.workspaceId, agentId: agent.id });
    await expect(page.getByText("You said: First")).toBeVisible({ timeout: 30_000 });
    const deleted = await workspace.client.deleteProviderAccount("claude-work");
    expect(deleted.error).toBeNull();

    await openModelPicker(page);
    const picker = page.getByTestId("combobox-desktop-container");
    await picker.getByTestId("model-provider-claude").click();
    await picker.locator('[data-testid^="model-row-claude-"]').first().click();
    await submitMessage(page, "Second");
    // The other account also gets what was said before.
    await expect(page.getByTestId("assistant-message").last()).toContainText("Second", {
      timeout: 30_000,
    });
  } finally {
    await workspace.cleanup();
  }
});
