import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { gotoAppShell, openSettings } from "./app";
import { getServerId } from "./server-id";
import { openSettingsHost, openSettingsHostSection } from "./settings";

export const PHONE = { width: 390, height: 844 };
export const DEVICES = [
  { device: "computer", viewport: { width: 1280, height: 720 } },
  { device: "phone", viewport: PHONE },
] as const;

/** Kept where a run is told to, as proof of how each page and dialog looks. */
export async function picture(page: Page, name: string) {
  const directory = process.env.E2E_ACCOUNT_PICTURES;
  if (!directory) return;
  // Dialogs and menus fade in.
  await page.waitForTimeout(700);
  const prefix = page.viewportSize()?.width === PHONE.width ? "phone-" : "";
  await page.screenshot({ path: path.join(directory, `${prefix}${name}.png`) });
}

export async function openAccounts(page: Page) {
  await gotoAppShell(page);
  await openSettings(page);
  await openSettingsHost(page, getServerId());
  await openSettingsHostSection(page, getServerId(), "accounts");
  await expect(page.getByTestId("accounts-page")).toBeVisible();
}

export function accountRow(page: Page, name: string) {
  return page
    .locator('[data-testid^="account-claude"], [data-testid^="account-codex"]')
    .filter({ hasText: name })
    .first();
}

export async function openAccountMenu(page: Page, name: string) {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
}

export const accountDialog = (page: Page) => page.getByTestId("account-dialog");

export async function finishClaudeSignIn(page: Page) {
  await accountDialog(page).getByTestId("account-code").fill("good#state");
  await accountDialog(page).getByTestId("account-dialog-confirm").click();
}
