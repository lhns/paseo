import { expect, test } from "../support/fixtures";
import { gotoAppShell } from "../support/helpers/app";
import { expectComposerVisible } from "../support/helpers/composer";
import { waitForConfirm } from "../support/helpers/confirm-dialog";
import { gotoWorkspace } from "../support/helpers/launcher";
import { seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { getServerId } from "../support/helpers/server-id";
import { openProjectContextMenu } from "../support/helpers/sidebar";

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

test("removing a project asks in the app and says its chats don't come back", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "remove-note-", title: "Removal" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    const row = page.locator('[data-testid^="sidebar-project-row-"]').first();
    const testId = await row.getAttribute("data-testid");
    const viewKey = testId!.replace("sidebar-project-row-", "");
    await openProjectContextMenu(page, viewKey);
    const asked = waitForConfirm(page);
    await page.getByTestId(`sidebar-project-menu-remove-${viewKey}`).click();
    const prompt = await asked;
    expect(prompt.message()).toContain("Adding the project again doesn't bring its chats back.");
    await prompt.dismiss();
    await expect(row).toBeVisible();
  } finally {
    await chat.cleanup();
  }
});

test("a project without worktree scripts gets no card about them", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "no-setup-card-", title: "Card" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await expectComposerVisible(page);
    await expect(page.getByTestId("sidebar-settings").first()).toBeVisible();
    await expect(page.locator('[data-testid^="worktree-setup-callout-"]')).toHaveCount(0);
  } finally {
    await chat.cleanup();
  }
});

test("a host without voice gets no voice buttons", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "no-voice-", title: "Voice" });
  try {
    // The test daemon has its speech features turned off.
    await gotoWorkspace(page, chat.workspaceId);
    await expectComposerVisible(page);
    await expect(page.getByTestId("combined-model-selector").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Start dictation" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Enable Voice mode" })).toHaveCount(0);
  } finally {
    await chat.cleanup();
  }
});

test("Agent settings on a phone closes with Done", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "phone-done-", title: "Done" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectComposerVisible(page);
    await page.getByTestId("combined-model-selector").filter({ visible: true }).first().click();
    await page.getByTestId("agent-settings-done").click();
    await expect(page.getByTestId("agent-controls-model-sheet")).toHaveCount(0);
  } finally {
    await chat.cleanup();
  }
});

test("a new schedule without any project offers to add one", async ({ page }) => {
  await gotoAppShell(page);
  await page.locator('[data-testid="sidebar-schedules"]:visible').click();
  await page.getByTestId("schedules-empty-new").click();
  await page.getByTestId("schedule-add-project").click();
  await expect(page.getByTestId("schedule-form-sheet")).toHaveCount(0);
  await expect(page.getByTestId("add-project-flow")).toBeVisible();
});
