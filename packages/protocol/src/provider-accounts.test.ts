import { describe, expect, it } from "vitest";
import { allowedSignInLink, isSignInError, readPastedSecret } from "./provider-accounts.js";

describe("allowedSignInLink", () => {
  it("allows the vendors' own sign-in pages", () => {
    const link = "https://claude.ai/oauth/authorize?z-PLACEHOLDER";
    expect(allowedSignInLink("claude", link)).toBe(link);
    expect(
      allowedSignInLink("claude", "https://claude.com/cai/oauth/authorize?a=1"),
    ).not.toBeNull();
    expect(allowedSignInLink("codex", "https://auth.openai.com/codex/device")).not.toBeNull();
  });

  it.each([
    "https://claude.ai.example.com/oauth/authorize",
    "https://claude.ai@example.com/oauth/authorize",
    "https://example.com@claude.ai/oauth/authorize",
    "http://claude.ai/oauth/authorize",
    "https://claude.ai:8443/oauth/authorize",
    "https://claude.ai/oauth/other",
    "https://auth.openai.com/codex/device",
    "javascript:alert(1)",
    "not a link",
  ])("refuses %s for Claude", (link) => {
    expect(allowedSignInLink("claude", link)).toBeNull();
  });
});

describe("readPastedSecret", () => {
  it("takes one line of visible characters", () => {
    expect(readPastedSecret("  abc#def \n")).toBe("abc#def");
    for (const text of ["", "a b", "a\nb", "a\u0003", "x".repeat(4097)]) {
      expect(readPastedSecret(text)).toBeNull();
    }
  });
});

describe("isSignInError", () => {
  it("knows what the agents say without a sign-in and with a refused one", () => {
    const claude = "Failed to authenticate. API Error: 401 OAuth token has expired.";
    expect(isSignInError("claude", `${claude}\n\ncode: authentication_failed`)).toBe(true);
    expect(isSignInError("codex", "Not logged in. Run `codex login` or set CODEX_API_KEY.")).toBe(
      true,
    );
    expect(isSignInError("codex", "workspace routing discovery unauthorized (401)")).toBe(true);
    expect(isSignInError("codex", "unexpected status 401 Unauthorized: x")).toBe(true);
  });

  it("leaves other errors alone", () => {
    expect(isSignInError("claude", "Overloaded\n\ncode: overloaded_error")).toBe(false);
    expect(isSignInError("claude", "The login page answers 401 Unauthorized")).toBe(false);
    expect(isSignInError("codex", "unexpected status 404 Not Found")).toBe(false);
    expect(isSignInError("opencode", "code: unauthorized")).toBe(false);
  });
});
