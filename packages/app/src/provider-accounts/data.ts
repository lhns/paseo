import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import type { ProviderAccount, ProviderAccountError } from "@getpaseo/protocol/provider-accounts";
import { useFetchQuery } from "@/data/query";
import { useHostFeature } from "@/runtime/host-features";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { useSessionStore } from "@/stores/session-store";

const accountsKey = (serverId: string) => ["provider-accounts", serverId] as const;

/** The host refused, for a reason that `accounts.errors` has a sentence for. */
export class AccountRequestError extends Error {
  constructor(readonly error: ProviderAccountError) {
    super(error.message);
    this.name = "AccountRequestError";
  }
}

export function requireSuccess<T extends { error: ProviderAccountError | null }>(result: T): T {
  if (result.error) throw new AccountRequestError(result.error);
  return result;
}

/** What went wrong, in the user's language where the host gave a reason this app knows. */
export function useAccountErrorText(): (error: unknown) => string {
  const { t, i18n } = useTranslation();
  return useCallback(
    (error) => {
      const known = error instanceof AccountRequestError ? error.error : null;
      const key = `accounts.errors.${known?.code}`;
      if (known && i18n.exists(key)) return t(key);
      return known?.message ?? (error instanceof Error ? error.message : String(error));
    },
    [i18n, t],
  );
}

/** Whether accounts can be managed here: an older host can't, and a client may not be allowed. */
export function useCanManageAccounts(serverId: string | null): boolean {
  const supported = useHostFeature(serverId, "providerAccounts");
  const allowed = useSessionStore((state) => {
    const permissions = state.sessions[serverId ?? ""]?.serverInfo?.permissions;
    return !permissions || permissions.includes("daemon.manage");
  });
  return supported && allowed;
}

export interface ProviderAccountsRead {
  supported: boolean;
  /** Undefined until the host answered. */
  accounts: readonly ProviderAccount[] | undefined;
  /** The agents accounts can be added for. */
  agents: readonly string[];
  error: unknown;
  refresh: () => Promise<void>;
}

const NONE: readonly string[] = [];

/** The host's accounts and whether each is signed in. */
export function useProviderAccounts(serverId: string | null): ProviderAccountsRead {
  const supported = useHostFeature(serverId, "providerAccounts");
  const client = useHostRuntimeClient(serverId ?? "");
  const queryClient = useQueryClient();
  const query = useFetchQuery({
    queryKey: accountsKey(serverId ?? ""),
    enabled: supported && Boolean(client),
    dataShape: "value",
    // Whatever opens a list asks again. The host looks at its sign-ins once a minute at most.
    staleTimeMs: 60_000,
    queryFn: async () => {
      if (!client) throw new Error("not connected");
      return requireSuccess(await client.listProviderAccounts());
    },
  });
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: accountsKey(serverId ?? "") }),
    [queryClient, serverId],
  );
  return {
    supported,
    accounts: query.data?.accounts,
    agents: query.data?.agents ?? NONE,
    error: query.error,
    refresh,
  };
}
