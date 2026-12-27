import { expect, test } from "../support/fixtures";
import { gotoWorkspace } from "../support/helpers/launcher";
import { seedMockAgentWorkspace } from "../support/helpers/mock-agent";

test("the sidebar is headed Projects, and each project has its own button", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "projects-heading-", title: "Heading" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await expect(page.getByText("Projects", { exact: true }).first()).toBeVisible();
    await expect(page.getByTestId("sidebar-global-new-workspace")).toHaveCount(0);
    // Without the pointer on its row.
    await expect(page.locator('[data-testid^="sidebar-project-new-worktree-"]')).toBeVisible();
  } finally {
    await chat.cleanup();
  }
});
