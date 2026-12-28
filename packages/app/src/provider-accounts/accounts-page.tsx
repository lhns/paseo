import type { ProviderAccount } from "@getpaseo/protocol/provider-accounts";
import Plus from "lucide-react-native/icons/plus";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import {
  SettingsAddRow,
  SettingsCard,
  SettingsRow,
  SettingsRowMenu,
  SettingsSection,
} from "@/components/settings";
import { useProviderIcon } from "@/components/provider-icons";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { LoadingState } from "@/components/ui/loading-state";
import { useToast } from "@/contexts/toast-context";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";
import { ICON_SIZE } from "@/styles/theme";
import { settingsStyles } from "@/styles/settings";
import { AppearanceText as Text } from "@/appearance/text";
import { confirmDialog } from "@/utils/confirm-dialog";
import {
  requireSuccess,
  useAccountErrorText,
  useCanManageAccounts,
  useProviderAccounts,
} from "./data";
import { agentLabel, shortAccountName } from "./names";
import { openAccountDialog } from "./store";

/** Settings > Accounts: the agents' accounts on this host, each with what can be done about it. */
export function AccountsPage({ serverId }: { serverId: string }) {
  const { t } = useTranslation();
  const connected = useHostRuntimeIsConnected(serverId);
  const canManage = useCanManageAccounts(serverId);
  const errorText = useAccountErrorText();
  const { supported, accounts, agents, error, refresh } = useProviderAccounts(serverId);
  const add = useCallback(() => openAccountDialog({ kind: "add", serverId }), [serverId]);
  const canAdd = canManage && agents.length > 0;
  const addButton = useMemo(
    () =>
      canAdd ? (
        <Button variant="ghost" leftIcon={Plus} onPress={add} testID="accounts-add">
          {t("accounts.add")}
        </Button>
      ) : null,
    [add, canAdd, t],
  );

  if (!connected || !supported || (error && !accounts)) {
    let message = t("accounts.unavailable");
    if (connected && !supported) message = t("accounts.unsupported");
    else if (connected) message = t("accounts.loadFailed", { message: errorText(error) });
    return (
      <SettingsSection title={t("accounts.title")}>
        <View style={[settingsStyles.card, styles.notice]} testID="accounts-notice">
          <Text style={styles.noticeText}>{message}</Text>
        </View>
      </SettingsSection>
    );
  }
  if (!accounts) return <LoadingState />;

  const byAgent = [...new Set(accounts.map((account) => account.agent))];
  return (
    <View testID="accounts-page">
      {byAgent.map((agent, index) => (
        <SettingsSection
          key={agent}
          title={agentLabel(agent)}
          trailing={index === 0 ? addButton : undefined}
        >
          <SettingsCard testID={`accounts-${agent}`}>
            {accounts
              .filter((account) => account.agent === agent)
              .map((account) => (
                <AccountRow
                  key={account.id}
                  serverId={serverId}
                  account={account}
                  canManage={canManage}
                  onChanged={refresh}
                />
              ))}
            {canAdd && agents.includes(agent) ? <AddRow serverId={serverId} agent={agent} /> : null}
          </SettingsCard>
        </SettingsSection>
      ))}
    </View>
  );
}

function AddRow({ serverId, agent }: { serverId: string; agent: string }) {
  const { t } = useTranslation();
  const add = useCallback(
    () => openAccountDialog({ kind: "add", serverId, agent }),
    [agent, serverId],
  );
  return (
    <SettingsAddRow label={t("accounts.add")} onPress={add} testID={`accounts-add-${agent}`} />
  );
}

function AccountRow({
  serverId,
  account,
  canManage,
  onChanged,
}: {
  serverId: string;
  account: ProviderAccount;
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const errorText = useAccountErrorText();
  const client = useHostRuntimeClient(serverId);
  const Icon = useProviderIcon(account.agent, serverId);
  const { kind, signedIn } = account;
  const name = shortAccountName(account);
  const signsIn = kind === "own" || kind === "subscription";

  const signIn = useCallback(
    () => openAccountDialog({ kind: "signIn", serverId, account }),
    [account, serverId],
  );
  const replaceKey = useCallback(
    () => openAccountDialog({ kind: "key", serverId, account }),
    [account, serverId],
  );
  const rename = useCallback(
    () => openAccountDialog({ kind: "rename", serverId, account }),
    [account, serverId],
  );
  const remove = useCallback(async () => {
    const confirmed = await confirmDialog({
      title: t("accounts.deleteTitle", { name }),
      message: t(kind === "shared" ? "accounts.deleteEntryMessage" : "accounts.deleteMessage"),
      confirmLabel: t("accounts.delete"),
      cancelLabel: t("common.actions.cancel"),
      destructive: true,
    });
    if (!confirmed || !client) return;
    try {
      requireSuccess(await client.deleteProviderAccount(account.id));
    } catch (error) {
      toast.error(errorText(error));
    }
    await onChanged();
  }, [account.id, client, errorText, kind, name, onChanged, t, toast]);
  const handleRemove = useCallback(() => void remove(), [remove]);

  const details = [
    kind === "own" ? null : t(`accounts.kinds.${kind}`),
    account.baseUrl ?? null,
    describeState(kind, signedIn, t),
  ].filter(Boolean);
  const leading = useMemo(() => <Icon size={ICON_SIZE.md} color={styles.icon.color} />, [Icon]);
  const needed = signedIn === false && canManage;

  return (
    <SettingsRow
      label={name}
      leading={leading}
      hint={details.join(" · ")}
      testID={`account-${account.id}`}
    >
      {canManage ? (
        <View style={styles.actions}>
          {needed && signsIn ? (
            <Button variant="outline" onPress={signIn} testID={`account-sign-in-${account.id}`}>
              {t("accounts.signIn")}
            </Button>
          ) : null}
          {needed && kind === "api_key" ? (
            <Button variant="outline" onPress={replaceKey}>
              {t("accounts.replaceKey")}
            </Button>
          ) : null}
          <SettingsRowMenu
            label={t("accounts.actionsFor", { name: `${agentLabel(account.agent)} ${name}` })}
            testID={`account-menu-${account.id}`}
          >
            {signsIn ? (
              <DropdownMenuItem onSelect={signIn} testID="account-menu-sign-in">
                {t(signedIn === false ? "accounts.signIn" : "accounts.signInAgain")}
              </DropdownMenuItem>
            ) : null}
            {kind === "api_key" ? (
              <DropdownMenuItem onSelect={replaceKey} testID="account-menu-key">
                {t("accounts.replaceKey")}
              </DropdownMenuItem>
            ) : null}
            {kind === "own" ? null : (
              <>
                <DropdownMenuItem onSelect={rename} testID="account-menu-rename">
                  {t("accounts.rename")}
                </DropdownMenuItem>
                <DropdownMenuItem destructive onSelect={handleRemove} testID="account-menu-delete">
                  {t("accounts.delete")}
                </DropdownMenuItem>
              </>
            )}
          </SettingsRowMenu>
        </View>
      ) : null}
    </SettingsRow>
  );
}

function describeState(
  kind: ProviderAccount["kind"],
  signedIn: boolean | null,
  t: (key: string) => string,
): string | null {
  if (signedIn === null) return null;
  if (kind === "api_key") return signedIn ? null : t("accounts.keyRefused");
  return t(signedIn ? "accounts.signedIn" : "accounts.signedOut");
}

const styles = StyleSheet.create((theme) => ({
  icon: { color: theme.colors.foreground },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  notice: {
    padding: theme.spacing[4],
    alignItems: "center",
  },
  noticeText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
}));
