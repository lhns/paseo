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
import { HostOfflineConnectionBanner } from "@/screens/settings/host-page";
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
        <Button
          variant="ghost"
          leftIcon={Plus}
          onPress={add}
          disabled={!connected}
          testID="accounts-add"
        >
          {t("providerAccounts.add")}
        </Button>
      ) : null,
    [add, canAdd, connected, t],
  );

  if (!accounts) {
    if (connected && supported && !error) return <LoadingState />;
    let message = t("providerAccounts.unavailable");
    if (connected && !supported) message = t("providerAccounts.unsupported");
    else if (connected) message = t("providerAccounts.loadFailed", { message: errorText(error) });
    return (
      <SettingsSection title={t("providerAccounts.title")}>
        <View style={[settingsStyles.card, styles.notice]} testID="accounts-notice">
          <Text style={styles.noticeText}>{message}</Text>
        </View>
      </SettingsSection>
    );
  }

  const byAgent = [...new Set(accounts.map((account) => account.agent))];
  return (
    <View testID="accounts-page">
      <HostOfflineConnectionBanner serverId={serverId} showFallback={!connected} />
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
                  disabled={!connected}
                  onChanged={refresh}
                />
              ))}
            {canAdd && agents.includes(agent) ? (
              <AddRow serverId={serverId} agent={agent} disabled={!connected} />
            ) : null}
          </SettingsCard>
        </SettingsSection>
      ))}
    </View>
  );
}

function AddRow({
  serverId,
  agent,
  disabled,
}: {
  serverId: string;
  agent: string;
  disabled: boolean;
}) {
  const { t } = useTranslation();
  const add = useCallback(
    () => openAccountDialog({ kind: "add", serverId, agent }),
    [agent, serverId],
  );
  return (
    <SettingsAddRow
      label={t("providerAccounts.add")}
      onPress={add}
      disabled={disabled}
      testID={`accounts-add-${agent}`}
    />
  );
}

function AccountRow({
  serverId,
  account,
  canManage,
  disabled,
  onChanged,
}: {
  serverId: string;
  account: ProviderAccount;
  canManage: boolean;
  /** The host can't be reached: its accounts show as they were last. */
  disabled: boolean;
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
      title: t("providerAccounts.deleteTitle", { name }),
      message: t(
        kind === "shared"
          ? "providerAccounts.deleteEntryMessage"
          : "providerAccounts.deleteMessage",
      ),
      confirmLabel: t("providerAccounts.delete"),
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
    kind === "own" ? null : t(`providerAccounts.kinds.${kind}`),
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
            <Button
              variant="outline"
              onPress={signIn}
              disabled={disabled}
              testID={`account-sign-in-${account.id}`}
            >
              {t("providerAccounts.signIn")}
            </Button>
          ) : null}
          {needed && kind === "api_key" ? (
            <Button variant="outline" onPress={replaceKey} disabled={disabled}>
              {t("providerAccounts.replaceKey")}
            </Button>
          ) : null}
          <SettingsRowMenu
            label={t("providerAccounts.actionsFor", {
              name: `${agentLabel(account.agent)} ${name}`,
            })}
            disabled={disabled}
            testID={`account-menu-${account.id}`}
          >
            {signsIn ? (
              <DropdownMenuItem onSelect={signIn} testID="account-menu-sign-in">
                {t(signedIn === false ? "providerAccounts.signIn" : "providerAccounts.signInAgain")}
              </DropdownMenuItem>
            ) : null}
            {kind === "api_key" ? (
              <DropdownMenuItem onSelect={replaceKey} testID="account-menu-key">
                {t("providerAccounts.replaceKey")}
              </DropdownMenuItem>
            ) : null}
            {kind === "own" ? null : (
              <>
                <DropdownMenuItem onSelect={rename} testID="account-menu-rename">
                  {t("providerAccounts.rename")}
                </DropdownMenuItem>
                <DropdownMenuItem destructive onSelect={handleRemove} testID="account-menu-delete">
                  {t("providerAccounts.delete")}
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
  if (kind === "api_key") return signedIn ? null : t("providerAccounts.keyRefused");
  return t(signedIn ? "providerAccounts.signedIn" : "providerAccounts.signedOut");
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
