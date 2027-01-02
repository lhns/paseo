import { describe, expect, it } from "vitest";
import { arrangeProviderList, type ListedRow } from "./list-arrangement";

function row(id: string, label: string, agent?: string): ListedRow {
  return {
    id,
    label,
    entry: { provider: id, status: "ready", enabled: true, extends: agent },
  };
}

describe("arrangeProviderList", () => {
  it("lists each agent once in the host's order, its accounts below it in theirs", () => {
    const rows = arrangeProviderList([
      row("claude-work", "Claude (Work)", "claude"),
      row("codex", "Codex"),
      row("claude", "Claude"),
      row("claude-home", "Claude (Home)", "claude"),
    ]);

    expect(rows.map(({ id, name, nested }) => [id, name, nested])).toEqual([
      ["codex", "Codex", false],
      ["claude", "Claude", false],
      ["claude-work", "Work", true],
      ["claude-home", "Home", true],
    ]);
  });

  it("keeps an entry whose agent isn't listed as a row of its own", () => {
    expect(arrangeProviderList([row("other", "Other", "acp")])).toMatchObject([
      { name: "Other", nested: false },
    ]);
  });
});
