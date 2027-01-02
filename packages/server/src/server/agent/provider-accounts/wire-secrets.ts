import type { MutableDaemonConfig, MutableDaemonConfigPatch } from "@getpaseo/protocol/messages";
import { isSecretEnvName, STORED_SECRET } from "@getpaseo/protocol/provider-accounts";

/**
 * The keys in providers' `env` at the config API boundary: a client gets `STORED_SECRET` in place of
 * each, and what it writes back that way keeps the value it stands for.
 */

type Env = Record<string, string>;
type Providers = MutableDaemonConfig["providers"];

function readEnv(entry: unknown): Env | null {
  const env = (entry as { env?: unknown } | undefined)?.env;
  return env && typeof env === "object" ? (env as Env) : null;
}

export function withoutProviderSecrets(providers: Providers): Providers {
  return Object.fromEntries(
    Object.entries(providers).map(([id, entry]) => {
      const env = readEnv(entry);
      if (!env) return [id, entry];
      const shown = Object.entries(env).map(([name, value]) => [
        name,
        // An empty one hides nothing, and says that the host's own isn't used.
        value && isSecretEnvName(name) ? STORED_SECRET : value,
      ]);
      return [id, { ...entry, env: Object.fromEntries(shown) }];
    }),
  );
}

/** A client replaces a provider's `env` whole, so what it couldn't see is put back. */
export function withStoredProviderSecrets(
  patch: MutableDaemonConfigPatch,
  current: Pick<MutableDaemonConfig, "providers">,
): MutableDaemonConfigPatch {
  if (!patch.providers) return patch;
  const providers = Object.entries(patch.providers).map(([id, entry]) => {
    const env = readEnv(entry);
    if (!env) return [id, entry];
    const stored = Object.hasOwn(current.providers, id) ? readEnv(current.providers[id]) : null;
    const restored = Object.entries(env).map(([name, value]) => {
      if (value !== STORED_SECRET) return [name, value];
      if (stored && Object.hasOwn(stored, name)) return [name, stored[name]];
      throw new Error(`Enter the value of ${name}: the one it stands for isn't known here.`);
    });
    return [id, { ...entry, env: Object.fromEntries(restored) }];
  });
  return { ...patch, providers: Object.fromEntries(providers) };
}
