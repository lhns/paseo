import { expect, test } from "../support/fixtures";
import { accountDialog, finishClaudeSignIn, PHONE, picture } from "../support/helpers/accounts";
import { openAgentRoute } from "../support/helpers/mock-agent";
import { seedWorkspace } from "../support/helpers/seed-client";
import { vendorCliDaemon } from "../support/helpers/vendor-cli";

const vendor = vendorCliDaemon();
test.use({ e2eDaemonConfig: vendor.config, e2eDaemonEnvironment: vendor.environment });

test("a message that failed for want of a sign-in is sent again after it", async ({ page }) => {
  const workspace = await seedWorkspace({ repoPrefix: "chat-sign-in-" });
  try {
    const agent = await workspace.client.createAgent({
      provider: "claude",
      cwd: workspace.repoPath,
      workspaceId: workspace.workspaceId,
      title: "Sign-in",
      initialPrompt: "Say hello",
    });
    await openAgentRoute(page, { workspaceId: workspace.workspaceId, agentId: agent.id });
    const notice = page.getByTestId("chat-sign-in-notice");
    await expect(notice).toContainText("You're not signed in to Claude.", { timeout: 30_000 });
    await expect(page.getByText("Please run /login")).toHaveCount(0);
    await picture(page, "chat-notice");
    await page.setViewportSize(PHONE);
    await picture(page, "chat-notice");

    await notice.getByTestId("chat-sign-in").click();
    await accountDialog(page).getByTestId("account-code").waitFor();
    await picture(page, "chat-sign-in");
    await finishClaudeSignIn(page);
    await expect(accountDialog(page)).toHaveCount(0);
    await expect(page.getByText("You said: Say hello")).toBeVisible({ timeout: 30_000 });
    // What failed before only says what it was.
    await expect(notice).toHaveCount(0);
    await expect(page.getByTestId("chat-sign-in-past")).toBeVisible();
    await picture(page, "chat-sent-again");
  } finally {
    await workspace.cleanup();
  }
});
