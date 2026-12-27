import type { Page } from "@playwright/test";

/** A question the app asks in its own dialog, shaped like the browser dialog it replaces. */
export interface ConfirmPrompt {
  type(): "confirm";
  message(): string;
  accept(): Promise<void>;
  dismiss(): Promise<void>;
}

/** Resolves once the app asks. Call it before the click that makes it ask, like waitForEvent. */
export async function waitForConfirm(
  page: Page,
  options: { timeout?: number } = {},
): Promise<ConfirmPrompt> {
  const confirm = page.getByTestId("confirm-dialog-confirm");
  await confirm.waitFor({ state: "visible", timeout: options.timeout ?? 30_000 });
  const title = await page.getByTestId("confirm-dialog-title").innerText();
  const body = await page.getByTestId("confirm-dialog-message").innerText();
  const answer = async (testId: string) => {
    await page.getByTestId(testId).click();
    await confirm.waitFor({ state: "detached" });
  };
  return {
    type: () => "confirm",
    message: () => `${title}\n\n${body}`,
    accept: () => answer("confirm-dialog-confirm"),
    dismiss: () => answer("confirm-dialog-cancel"),
  };
}

/** Answers the next question with `handle`, like page.once("dialog"). */
export function onceConfirm(page: Page, handle: (prompt: ConfirmPrompt) => unknown): void {
  void waitForConfirm(page)
    .then(handle)
    .catch(() => undefined);
}

/** Answers every question from now on, like page.on("dialog"), until the returned function runs. */
export function onEveryConfirm(page: Page, handle: (prompt: ConfirmPrompt) => unknown): () => void {
  let stopped = false;
  const answerNext = async (): Promise<void> => {
    const prompt = await waitForConfirm(page, { timeout: 0 });
    if (stopped) return;
    await handle(prompt);
    // The handler may not wait for its answer, and the same question must not count twice.
    await page.getByTestId("confirm-dialog-confirm").waitFor({ state: "detached" });
    await answerNext();
  };
  void answerNext().catch(() => undefined);
  return () => {
    stopped = true;
  };
}
