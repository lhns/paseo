import type { EventEmitter } from "node:events";
import type { Dialog, ElementHandle, Page } from "@playwright/test";

const MAX_FAILURES = 5;

/** A question the app asks in its own dialog, answered like a browser dialog. */
export type ConfirmPrompt = Pick<Dialog, "type" | "message" | "accept" | "dismiss">;

/** Resolves once the app asks. */
export async function waitForConfirm(
  page: Page,
  options: { timeout?: number } = {},
): Promise<ConfirmPrompt> {
  const timeout = options.timeout ?? 30_000;
  await page.getByTestId("confirm-dialog-confirm").waitFor({ state: "visible", timeout });
  const title = await page.getByTestId("confirm-dialog-title").innerText();
  const body = await page.getByTestId("confirm-dialog-message").innerText();
  const answer = async (testId: string) => {
    const button = await page.getByTestId(testId).elementHandle();
    await button?.click();
    await gone(button, 30_000);
  };
  return {
    type: () => "confirm",
    message: () => `${title}\n\n${body}`,
    accept: () => answer("confirm-dialog-confirm"),
    dismiss: () => answer("confirm-dialog-cancel"),
  };
}

/** This element and not the next question's. One that is already detached counts as gone. */
async function gone(element: ElementHandle | null, timeout: number): Promise<void> {
  await element?.waitForElementState("hidden", { timeout }).catch(() => undefined);
}

/**
 * Reports every question of the app as the page's "dialog" event. Paseo asks in the browser's box,
 * and its specs answer that event; this way they stay as upstream has them.
 */
export function reportConfirmsAsDialogs(page: Page): void {
  const reportNext = async (): Promise<void> => {
    const prompt = await waitForConfirm(page, { timeout: 0 });
    const asked = await page.getByTestId("confirm-dialog-confirm").elementHandle();
    (page as unknown as EventEmitter).emit("dialog", prompt);
    await gone(asked, 0);
  };
  const reportAll = async (failuresLeft: number): Promise<void> => {
    const reported = await reportNext().then(
      () => true,
      () => false,
    );
    // A navigation can take a question away while it is read. At the test's end every call fails.
    if (reported) await reportAll(MAX_FAILURES);
    else if (failuresLeft > 0 && !page.isClosed()) await reportAll(failuresLeft - 1);
  };
  void reportAll(MAX_FAILURES);
}
