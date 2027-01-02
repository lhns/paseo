import { expect, test } from "../support/fixtures";
import { openModelPicker } from "../support/helpers/agent-profiles";
import { expectComposerVisible } from "../support/helpers/composer";
import { clickNewChat, gotoWorkspace } from "../support/helpers/launcher";
import { seedMockAgentWorkspace } from "../support/helpers/mock-agent";
import { vendorCliDaemon } from "../support/helpers/vendor-cli";

// The picker lists no models of an agent nobody is signed in to.
const vendor = vendorCliDaemon({ signedIn: true });
test.use({ e2eDaemonConfig: vendor.config, e2eDaemonEnvironment: vendor.environment });

test("an agent chosen inside a chat is what the next new tab starts with", async ({ page }) => {
  const chat = await seedMockAgentWorkspace({ repoPrefix: "chat-agent-", title: "Choice" });
  try {
    await gotoWorkspace(page, chat.workspaceId);
    await expectComposerVisible(page);
    const trigger = page.getByTestId("combined-model-selector").filter({ visible: true }).first();
    await openModelPicker(page);
    const picker = page.getByTestId("combobox-desktop-container");
    await picker.getByTestId("model-provider-claude").click();
    await picker.locator('[data-testid^="model-row-claude-"]').first().click();
    const chosen = await trigger.innerText();

    await clickNewChat(page);
    await expect(trigger).toHaveText(chosen);
  } finally {
    await chat.cleanup();
  }
});
