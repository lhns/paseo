import { expect, test } from "../support/fixtures";
import { expectComposerVisible } from "../support/helpers/composer";
import { gotoWorkspace } from "../support/helpers/launcher";
import { seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { getServerId } from "../support/helpers/server-id";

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

test("a phone names no host while there is only one", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "sole-host-", title: "Host" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectComposerVisible(page);
    await expect(page.getByTestId(`host-badge-${getServerId()}`)).toHaveCount(0);
  } finally {
    await chat.cleanup();
  }
});
