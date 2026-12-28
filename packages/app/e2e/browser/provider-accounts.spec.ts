import { expect, type Page, test } from "../support/fixtures";
import { openModelPicker } from "../support/helpers/agent-profiles";
import { gotoAppShell, openSettings } from "../support/helpers/app";
import { expectComposerVisible } from "../support/helpers/composer";
import { clickNewChat, gotoWorkspace } from "../support/helpers/launcher";
import { seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { getServerId } from "../support/helpers/server-id";
import { openSettingsHost, openSettingsHostSection } from "../support/helpers/settings";
import { vendorCliDaemon } from "../support/helpers/vendor-cli";

const vendor = vendorCliDaemon({ signedIn: true });

/** Claude with two further entries that extend it, as in docs/custom-providers.md. */
test.use({
  e2eDaemonEnvironment: vendor.environment,
  e2eDaemonConfig: {
    version: 1,
    agents: {
      providers: {
        claude: vendor.config.agents.providers.claude,
        "claude-work": { extends: "claude", label: "Claude (Work)" },
        "claude-private": { extends: "claude", label: "Claude (Private)" },
        codex: { enabled: false },
        copilot: { enabled: false },
        omp: { enabled: false },
        opencode: { enabled: false },
        pi: { enabled: false },
      },
    },
  },
});

function modelTrigger(page: Page) {
  return page.getByTestId("combined-model-selector").filter({ visible: true }).first();
}

test("the picker lists an agent once, with its accounts above the models", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({
    repoPrefix: "provider-accounts-",
    title: "Accounts",
  });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await clickNewChat(page);
    await expectComposerVisible(page);
    await openModelPicker(page);
    const picker = page.getByTestId("combobox-desktop-container");

    await expect(picker.getByTestId("model-provider-claude")).toBeVisible();
    await expect(picker.getByTestId("model-provider-claude-work")).toHaveCount(0);
    await picker.getByTestId("model-provider-claude").click();
    await expect(picker.getByTestId("model-accounts")).toContainText("Default");
    await expect(picker.getByTestId("model-accounts")).toContainText("Private");
    await picker.getByTestId("model-account-claude-work").click();
    await picker.locator('[data-testid^="model-row-claude-work-"]').first().click();
    await expect(modelTrigger(page)).toContainText("· Work");

    // Choosing another account of the agent in use switches to it at once.
    await openModelPicker(page);
    await picker.getByTestId("model-account-claude-private").click();
    await expect(modelTrigger(page)).toContainText("· Private");
  } finally {
    await chat.cleanup();
  }
});

test("a phone lists the agent once too", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "phone-accounts-", title: "Phone" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectComposerVisible(page);
    await modelTrigger(page).click();
    await page.getByTestId("agent-controls-model").click();
    await expect(page.getByTestId("model-provider-claude-work")).toHaveCount(0);
    await page.getByTestId("model-provider-claude").click();
    await expect(page.getByTestId("model-account-claude-work")).toBeVisible();
  } finally {
    await chat.cleanup();
  }
});

test("Settings lists the agent once, with its accounts below it", async ({ page }) => {
  await gotoAppShell(page);
  await openSettings(page);
  await openSettingsHost(page, getServerId());
  await openSettingsHostSection(page, getServerId(), "providers");

  const rows = page.getByTestId("provider-list").locator('[data-testid^="provider-row-claude"]');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Claude");
  await expect(rows.nth(1)).toContainText("Work");
  await expect(rows.nth(1)).not.toContainText("Claude");
  await expect(rows.nth(2)).not.toContainText("Claude");
  // An agent that can be used comes before those that aren't installed or are off.
  await expect(
    page.getByTestId("provider-list").locator('[data-testid^="provider-row-"]').nth(3),
  ).toHaveAttribute("data-testid", "provider-row-mock");
});

test("an account chosen inside a chat is what the next new tab starts with", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "chat-choice-", title: "Choice" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await expectComposerVisible(page);
    await openModelPicker(page);
    const picker = page.getByTestId("combobox-desktop-container");
    await picker.getByTestId("model-provider-claude").click();
    await picker.getByTestId("model-account-claude-work").click();
    await picker.locator('[data-testid^="model-row-claude-work-"]').first().click();
    await expect(modelTrigger(page)).toContainText("· Work");

    await clickNewChat(page);
    await expect(modelTrigger(page)).toContainText("· Work");
  } finally {
    await chat.cleanup();
  }
});
