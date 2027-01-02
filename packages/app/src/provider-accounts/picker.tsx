import type { ProviderAccount } from "@getpaseo/protocol/provider-accounts";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { Button } from "@/components/ui/button";
import { useCurrentOverlayLayer } from "@/lib/overlay-root";
import type { ProviderSelectorProvider } from "@/provider-selection/provider-selection";
import { useCanManageAccounts, useProviderAccounts } from "./data";
import { serviceName, shortAccountName } from "./names";
import { openAccountDialog } from "./store";

const NONE: readonly string[] = [];

/**
 * What the model picker lists: an account that is known to be signed out shows a way to sign in
 * in place of its models, also in the search.
 */
export function usePickerAccounts(
  serverId: string | null,
  providers: readonly ProviderSelectorProvider[],
): {
  providers: ProviderSelectorProvider[];
  addAccountFor: readonly string[];
  refresh: () => Promise<void>;
} {
  const { accounts, agents, refresh } = useProviderAccounts(serverId);
  const canManage = useCanManageAccounts(serverId);
  const listed = useMemo(() => {
    const signedOut = new Map(
      accounts
        ?.filter(({ signedIn }) => signedIn === false)
        .map((account) => [account.id, account]),
    );
    return providers.map((provider): ProviderSelectorProvider => {
      const account = signedOut.get(provider.id);
      return account ? { ...provider, modelSelection: { kind: "signedOut", account } } : provider;
    });
  }, [accounts, providers]);
  return { providers: listed, addAccountFor: canManage ? agents : NONE, refresh };
}

/** In place of the models of an account that is signed out. */
export function PickerSignIn({
  serverId,
  account,
  onOpen,
}: {
  serverId: string | null;
  account: ProviderAccount;
  /** Before the dialog opens over the picker. */
  onOpen?: () => void;
}) {
  const { t } = useTranslation();
  const canManage = useCanManageAccounts(serverId);
  const overlayParentLayer = useCurrentOverlayLayer();
  const isKey = account.kind === "api_key";
  let message = t("providerAccounts.picker.signedOut", { name: shortAccountName(account) });
  if (isKey) message = t("providerAccounts.picker.keyRefused", { name: shortAccountName(account) });
  else if (account.kind === "own") {
    message = t("providerAccounts.notice.missingOwn", { service: serviceName(account.agent) });
  }
  const open = useCallback(() => {
    if (!serverId) return;
    onOpen?.();
    // An entry without a sign-in of its own uses the agent's.
    const target: ProviderAccount =
      account.kind === "shared" ? { ...account, id: account.agent, kind: "own" } : account;
    openAccountDialog({
      kind: isKey ? "key" : "signIn",
      serverId,
      account: target,
      overlayParentLayer: onOpen ? 0 : overlayParentLayer,
    });
  }, [account, isKey, onOpen, overlayParentLayer, serverId]);
  return (
    <View style={styles.root} testID="model-picker-signed-out">
      <Text style={styles.text}>{message}</Text>
      {canManage ? (
        <Button variant="default" onPress={open} testID="model-picker-sign-in">
          {t(isKey ? "providerAccounts.replaceKey" : "providerAccounts.signIn")}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  root: {
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[6],
  },
  text: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    textAlign: "center",
  },
}));
