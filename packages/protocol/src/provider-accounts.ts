import { z } from "zod";

/**
 * Accounts of an agent: the config entries that extend it, plus the agent's own sign-in, whose id
 * is the agent's. See docs/provider-accounts.md.
 */

/** The agents whose vendor command can sign in from the app. */
export const SIGN_IN_AGENTS = ["claude", "codex"] as const;
export type SignInAgent = (typeof SIGN_IN_AGENTS)[number];

export function isSignInAgent(agent: string): agent is SignInAgent {
  return (SIGN_IN_AGENTS as readonly string[]).includes(agent);
}

/** The only pages a sign-in may open. The host checks what the command prints, the app again. */
const SIGN_IN_PAGES: Record<SignInAgent, { hosts: string[]; paths: string[] }> = {
  claude: {
    hosts: ["claude.ai", "claude.com", "platform.claude.com"],
    paths: ["/oauth/authorize", "/cai/oauth/authorize"],
  },
  codex: { hosts: ["auth.openai.com"], paths: ["/codex/device"] },
};

export function allowedSignInLink(agent: SignInAgent, text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const { hosts, paths } = SIGN_IN_PAGES[agent];
  const allowed =
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.port &&
    hosts.includes(url.hostname) &&
    paths.includes(url.pathname);
  return allowed ? url.href : null;
}

/** A pasted code or key: one line of visible characters, or null. */
export function readPastedSecret(text: string): string | null {
  const trimmed = text.trim();
  return /^[\x21-\x7e]{1,4096}$/.test(trimmed) ? trimmed : null;
}

/** Whether a failed turn's text says that nobody is signed in, or that the vendor refused who is. */
export function isSignInError(agent: string, error: string): boolean {
  if (agent === "claude") return /^code: authentication_failed$/m.test(error);
  if (agent !== "codex") return false;
  // Codex gives some refused requests the code of a lost connection; its words tell them apart.
  return (
    /^code: unauthorized$/m.test(error) ||
    /unexpected status 401 Unauthorized|\bunauthorized \(401\)|Not logged in/.test(error)
  );
}

/** What the host shows in place of a key in a provider's `env`. Written back, the key stays. */
export const STORED_SECRET = "••••••••";

const SECRET_ENV_NAME = /(?:^|_)(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|CUSTOM_HEADERS)$/i;

/** Whether a variable is named like a secret, which the host keeps to itself. */
export function isSecretEnvName(name: string): boolean {
  return SECRET_ENV_NAME.test(name);
}

export const ProviderAccountSchema = z.object({
  /** The config entry's id; the agent's id for its own sign-in. */
  id: z.string(),
  agent: z.string(),
  label: z.string(),
  /** `own` is the agent's own sign-in. `shared` is an entry that uses it too. */
  kind: z.enum(["own", "subscription", "api_key", "shared"]),
  baseUrl: z.string().optional(),
  /** Null where the host can't tell. */
  signedIn: z.boolean().nullable(),
});

export const ProviderAccountErrorSchema = z.object({ code: z.string(), message: z.string() });

export const ProviderSignInSchema = z.object({
  id: z.string(),
  agent: z.string(),
  status: z.enum(["starting", "waiting", "checking", "done", "failed"]),
  /** The vendor's page to open. */
  link: z.string().optional(),
  /** The code to type on that page. Without one the page gives a code to submit here. */
  userCode: z.string().optional(),
  /** The code submitted last was incomplete, and another one is awaited. */
  codeRefused: z.boolean().optional(),
  /** The account that was signed in, once done. */
  accountId: z.string().optional(),
  error: ProviderAccountErrorSchema.optional(),
});

const response = <T extends string, S extends z.ZodRawShape>(type: T, shape: S) =>
  z.object({
    type: z.literal(type),
    payload: z.object({
      ...shape,
      error: ProviderAccountErrorSchema.nullable(),
      requestId: z.string(),
    }),
  });

export const ProviderAccountListRequestSchema = z.object({
  type: z.literal("provider.account.list.request"),
  /** Ask the vendors' commands again instead of answering from a recent look. */
  refresh: z.boolean().optional(),
  requestId: z.string(),
});
export const ProviderAccountListResponseSchema = response("provider.account.list.response", {
  accounts: z.array(ProviderAccountSchema),
  /** The agents accounts can be added for on this host. */
  agents: z.array(z.string()),
});

export const ProviderAccountAddKeyRequestSchema = z.object({
  type: z.literal("provider.account.add_key.request"),
  agent: z.string(),
  label: z.string(),
  key: z.string(),
  baseUrl: z.string().optional(),
  requestId: z.string(),
});
export const ProviderAccountAddKeyResponseSchema = response("provider.account.add_key.response", {
  accountId: z.string().nullable(),
});

export const ProviderAccountUpdateRequestSchema = z.object({
  type: z.literal("provider.account.update.request"),
  accountId: z.string(),
  label: z.string().optional(),
  /** Replaces the key of an account that has one, and its address with it (null: the vendor's). */
  key: z.string().optional(),
  baseUrl: z.string().nullable().optional(),
  requestId: z.string(),
});
export const ProviderAccountUpdateResponseSchema = response("provider.account.update.response", {});

export const ProviderAccountDeleteRequestSchema = z.object({
  type: z.literal("provider.account.delete.request"),
  accountId: z.string(),
  requestId: z.string(),
});
export const ProviderAccountDeleteResponseSchema = response("provider.account.delete.response", {});

export const ProviderAccountSignInStartRequestSchema = z.object({
  type: z.literal("provider.account.sign_in.start.request"),
  agent: z.string(),
  /** Signs in to this account. Without it an account named `label` is added. */
  accountId: z.string().optional(),
  label: z.string().optional(),
  requestId: z.string(),
});
export const ProviderAccountSignInStartResponseSchema = response(
  "provider.account.sign_in.start.response",
  { signIn: ProviderSignInSchema.nullable() },
);

/** Asked repeatedly: signing in on a phone leaves the app, and it reconnects on return. */
export const ProviderAccountSignInGetStateRequestSchema = z.object({
  type: z.literal("provider.account.sign_in.get_state.request"),
  signInId: z.string(),
  requestId: z.string(),
});
export const ProviderAccountSignInGetStateResponseSchema = response(
  "provider.account.sign_in.get_state.response",
  { signIn: ProviderSignInSchema.nullable() },
);

export const ProviderAccountSignInSubmitCodeRequestSchema = z.object({
  type: z.literal("provider.account.sign_in.submit_code.request"),
  signInId: z.string(),
  code: z.string(),
  requestId: z.string(),
});
export const ProviderAccountSignInSubmitCodeResponseSchema = response(
  "provider.account.sign_in.submit_code.response",
  { signIn: ProviderSignInSchema.nullable() },
);

export const ProviderAccountSignInCancelRequestSchema = z.object({
  type: z.literal("provider.account.sign_in.cancel.request"),
  signInId: z.string(),
  requestId: z.string(),
});
export const ProviderAccountSignInCancelResponseSchema = response(
  "provider.account.sign_in.cancel.response",
  {},
);

export type ProviderAccount = z.infer<typeof ProviderAccountSchema>;
export type ProviderAccountError = z.infer<typeof ProviderAccountErrorSchema>;
export type ProviderSignIn = z.infer<typeof ProviderSignInSchema>;
