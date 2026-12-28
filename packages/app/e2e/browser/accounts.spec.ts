import { expect, test } from "../support/fixtures";
import {
  accountDialog as dialog,
  DEVICES,
  finishClaudeSignIn,
  openAccounts,
  openAccountMenu,
  accountRow,
  picture,
} from "../support/helpers/accounts";
import { gotoAppShell, openSettings } from "../support/helpers/app";
import { waitForConfirm } from "../support/helpers/confirm-dialog";
import { getE2EDaemonPort, wsRoutePatternForPort } from "../support/helpers/daemon-port";
import { getServerId } from "../support/helpers/server-id";
import { openSettingsHost } from "../support/helpers/settings";
import { vendorCliDaemon } from "../support/helpers/vendor-cli";

const vendor = vendorCliDaemon();
test.use({ e2eDaemonConfig: vendor.config, e2eDaemonEnvironment: vendor.environment });

for (const { device, viewport } of DEVICES) {
  test(`accounts are added, changed and deleted in Settings on a ${device}`, async ({ page }) => {
    await openAccounts(page);
    await page.setViewportSize(viewport);
    await expect(page.getByTestId("account-claude")).toContainText("Default");
    await expect(page.getByTestId("account-claude")).toContainText("Not signed in");

    await page.getByTestId("accounts-add").click();
    await picture(page, "add-account");
    await dialog(page).getByTestId("account-way-key").click();
    await dialog(page).getByTestId("account-name").fill("Office");
    await dialog(page).getByTestId("account-key").fill("sk-secret");
    await dialog(page).getByTestId("account-base-url").fill("not an address");
    await page.getByTestId("account-dialog-confirm").click();
    await expect(page.getByTestId("account-dialog-problem")).toContainText("Enter an address");
    await expect(page.getByTestId("account-dialog-problem")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("account-dialog-cancel")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("account-dialog-confirm")).toBeInViewport({ ratio: 1 });
    await picture(page, "add-key");
    await dialog(page).getByTestId("account-base-url").fill("https://gateway.example.com");
    await page.getByTestId("account-dialog-confirm").click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(accountRow(page, "Office")).toContainText("API key · https://gateway.example.com");

    await openAccountMenu(page, "Claude Office");
    await picture(page, "account-menu");
    await page.getByTestId("account-menu-rename").click();
    await dialog(page).getByTestId("account-name").fill("Work");
    await picture(page, "rename");
    await page.getByTestId("account-dialog-confirm").click();
    await expect(accountRow(page, "Work")).toBeVisible();
    await expect(accountRow(page, "Office")).toHaveCount(0);

    await openAccountMenu(page, "Claude Work");
    await page.getByTestId("account-menu-key").click();
    await dialog(page).getByTestId("account-key").fill("sk-other");
    await dialog(page).getByTestId("account-base-url").fill("");
    await picture(page, "replace-key");
    await page.getByTestId("account-dialog-confirm").click();
    await expect(accountRow(page, "Work")).not.toContainText("gateway.example.com");

    await openAccountMenu(page, "Claude Work");
    const asked = waitForConfirm(page);
    await page.getByTestId("account-menu-delete").click();
    const prompt = await asked;
    await picture(page, "delete");
    await prompt.accept();
    await expect(accountRow(page, "Work")).toHaveCount(0);

    // The agent's own sign-in can only be signed in to.
    await openAccountMenu(page, "Claude Default");
    await expect(page.getByTestId("account-menu-sign-in")).toBeVisible();
    await expect(page.getByTestId("account-menu-delete")).toHaveCount(0);
  });

  test(`a Claude subscription is signed in to in a dialog on a ${device}`, async ({ page }) => {
    const name = `Team ${device}`;
    await openAccounts(page);
    await page.setViewportSize(viewport);
    await page.getByTestId("accounts-add-claude").click();
    await dialog(page).getByTestId("account-name").fill(name);
    await page.getByTestId("account-dialog-confirm").click();
    await expect(dialog(page).getByTestId("account-open-page")).toHaveText("Open claude.ai");
    await picture(page, "sign-in-claude");
    await page.context().route("https://claude.ai/**", (route) => route.fulfill({ body: "Page" }));
    const opened = page.waitForEvent("popup");
    await dialog(page).getByTestId("account-open-page").click();
    const popup = await opened;
    await popup.waitForURL("https://claude.ai/oauth/authorize?*");
    await popup.close();

    await dialog(page).getByTestId("account-code").fill("half");
    await page.getByTestId("account-dialog-confirm").click();
    await expect(page.getByTestId("account-dialog-problem")).toContainText("whole code");
    await picture(page, "sign-in-incomplete");
    await dialog(page).getByTestId("account-code").fill("wrong#code");
    await page.getByTestId("account-dialog-confirm").click();
    await expect(page.getByTestId("account-dialog-problem")).toContainText("didn't work");
    await picture(page, "sign-in-failed");
    await page.getByTestId("account-dialog-confirm").click();
    await finishClaudeSignIn(page);
    await expect(dialog(page).getByTestId("account-dialog-signed-in")).toContainText(name);
    await picture(page, "signed-in");
    await page.getByTestId("account-dialog-done").click();
    await expect(accountRow(page, name)).toContainText("Subscription · Signed in");
    await expect(page.getByTestId("account-claude")).toContainText("Not signed in");
  });

  test(`Codex is signed in to with a code to type on its page on a ${device}`, async ({ page }) => {
    const name = `Private ${device}`;
    await openAccounts(page);
    await page.setViewportSize(viewport);
    await page.getByTestId("accounts-add-codex").click();
    await dialog(page).getByTestId("account-name").fill(name);
    await page.getByTestId("account-dialog-confirm").click();
    await expect(dialog(page).getByTestId("account-user-code")).toHaveText("ABCD-12345");
    await expect(dialog(page).getByTestId("account-open-page")).toHaveText("Open auth.openai.com");
    await expect(dialog(page).getByTestId("account-code")).toHaveCount(0);
    await picture(page, "sign-in-codex");
    vendor.approve();
    await expect(dialog(page).getByTestId("account-dialog-signed-in")).toBeVisible();
    await page.getByTestId("account-dialog-done").click();
    await expect(accountRow(page, name)).toContainText("Signed in");
    await expect(page.getByTestId("account-codex")).toContainText("Not signed in");
    await picture(page, "accounts");
  });
}

test("a host without accounts shows no page for them", async ({ page }) => {
  await page.routeWebSocket(wsRoutePatternForPort(getE2EDaemonPort()), (browser) => {
    const server = browser.connectToServer();
    browser.onMessage((message) => server.send(message));
    server.onMessage((message) => {
      if (typeof message !== "string" || !message.includes('"providerAccounts":true')) {
        browser.send(message);
        return;
      }
      browser.send(message.replace('"providerAccounts":true', '"providerAccounts":false'));
    });
  });
  await gotoAppShell(page);
  await openSettings(page);
  await openSettingsHost(page, getServerId());
  const sidebar = page.getByTestId("settings-sidebar");
  await expect(sidebar.getByTestId("settings-host-section-providers")).toBeVisible();
  await expect(sidebar.getByTestId("settings-host-section-accounts")).toHaveCount(0);
});
