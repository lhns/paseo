import { describe, expect, it } from "vitest";
import { arrangeProviderList } from "./list-arrangement";
import type { ProviderEntry } from "./provider-config";

function entry(provider: string, overrides: Partial<ProviderEntry> = {}): ProviderEntry {
  return { provider, status: "ready", enabled: true, ...overrides };
}

function definition(id: string, label: string) {
  return { id, label, description: "", defaultModeId: null, modes: [] };
}

describe("arrangeProviderList", () => {
  it("lists usable agents first, each once with its accounts below it", () => {
    const rows = arrangeProviderList(
      [
        definition("codex", "Codex"),
        definition("claude", "Claude"),
        definition("pi", "Pi"),
        definition("claude-work", "Claude (Work)"),
      ],
      [
        entry("codex", { status: "unavailable" }),
        entry("claude"),
        entry("pi", { status: "unavailable", enabled: false }),
        entry("claude-work", { extends: "claude" }),
      ],
    );

    expect(rows.map((row) => [row.entry.provider, row.label, row.nested])).toEqual([
      ["claude", "Claude", false],
      ["claude-work", "Work", true],
      ["codex", "Codex", false],
      ["pi", "Pi", false],
    ]);
  });
});
