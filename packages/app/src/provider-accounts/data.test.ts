// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAccountsElsewhereStore, useKeepsAccounts } from "./data";

vi.mock("@/runtime/host-features", () => ({
  useHostFeature: (serverId: string | null) => serverId !== "old",
}));
vi.mock("@/data/host-query", () => ({ useHostQuery: () => ({}) }));

afterEach(() => {
  cleanup();
  useAccountsElsewhereStore.setState({ serverIds: new Set() });
});

it("leaves out a host that can't keep accounts, or whose accounts are kept elsewhere", () => {
  const keeps = (serverId: string) => renderHook(() => useKeepsAccounts(serverId)).result;
  const [one, other, old] = [keeps("one"), keeps("other"), keeps("old")];
  expect([one.current, other.current, old.current]).toEqual([true, true, false]);
  act(() => useAccountsElsewhereStore.setState({ serverIds: new Set(["one"]) }));
  expect([one.current, other.current]).toEqual([false, true]);
});
