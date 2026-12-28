import { expect, test } from "../support/fixtures";
import { accountDialog, finishClaudeSignIn, PHONE, picture } from "../support/helpers/accounts";
import { openModelPicker } from "../support/helpers/agent-profiles";
import { expectComposerVisible } from "../support/helpers/composer";
import { clickNewChat, gotoWorkspace } from "../support/helpers/launcher";
import { seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { vendorCliDaemon } from "../support/helpers/vendor-cli";

const vendor = vendorCliDaemon();
test.use({ e2eDaemonConfig: vendor.config, e2eDaemonEnvironment: vendor.environment });

test("the picker offers a sign-in in place of models that wouldn't answer", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "picker-sign-in-", title: "Picker" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await clickNewChat(page);
    await expectComposerVisible(page);
    await openModelPicker(page);
    const picker = page.getByTestId("combobox-desktop-container");
    await picker.getByTestId("model-provider-claude").click();
    await expect(picker.getByTestId("model-picker-signed-out")).toContainText(
      "You're not signed in to Claude.",
    );
    await expect(picker.locator('[data-testid^="model-row-claude-"]')).toHaveCount(0);
    await picture(page, "picker-signed-out");

    // Another account is added from here, and its models are there at once.
    await picker.getByTestId("model-account-add").click();
    await accountDialog(page).getByTestId("account-name").fill("Work");
    await accountDialog(page).getByTestId("account-dialog-confirm").click();
    await finishClaudeSignIn(page);
    await accountDialog(page).getByTestId("account-dialog-done").click();
    await openModelPicker(page);
    await picker.getByTestId("model-provider-claude").click();
    await expect(picker.getByTestId("model-accounts")).toContainText("Work");
    await picker.getByRole("button", { name: "Work", exact: true }).click();
    await expect(picker.locator('[data-testid^="model-row-claude-"]').first()).toBeVisible();
    await picture(page, "picker-accounts");
    await picker.getByRole("button", { name: "Default", exact: true }).click();
    await expect(picker.getByTestId("model-picker-signed-out")).toBeVisible();

    await picker.getByTestId("model-accounts-manage").click();
    await expect(page.getByTestId("accounts-page")).toBeVisible();
  } finally {
    await chat.cleanup();
  }
});

test("a phone signs in over the picker, and goes on there", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "phone-sign-in-", title: "Phone" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await page.setViewportSize(PHONE);
    await expectComposerVisible(page);
    await page.getByTestId("combined-model-selector").filter({ visible: true }).first().click();
    await page.getByTestId("agent-controls-model").click();
    await page.getByTestId("model-provider-codex").click();
    await expect(page.getByTestId("model-picker-signed-out")).toBeVisible();
    await picture(page, "picker-signed-out");
    await page.getByTestId("model-picker-sign-in").click();
    await expect(accountDialog(page).getByTestId("account-user-code")).toBeVisible();
    await picture(page, "picker-sign-in");
    vendor.approve();
    await accountDialog(page).getByTestId("account-dialog-done").click();
    await expect(page.getByTestId("model-picker-signed-out")).toHaveCount(0);

    await page.getByTestId("model-accounts-manage").click();
    await expect(page.getByTestId("accounts-page")).toBeVisible();
    await expect(page.getByTestId("account-codex")).toContainText("Signed in");
  } finally {
    await chat.cleanup();
  }
});
