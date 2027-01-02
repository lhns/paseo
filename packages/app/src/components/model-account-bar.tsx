import Plus from "lucide-react-native/icons/plus";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { ModelPickerAccounts } from "@/components/model-browser-panes-view";
import { Button } from "@/components/ui/button";
import { useCurrentOverlayLayer } from "@/lib/overlay-root";
import { openAccountsSettings } from "@/navigation/settings-navigation";
import { openAccountDialog } from "@/provider-accounts";

/** The accounts of one agent, above its models, and the ways to another one. */
export function ModelAccountBar({
  accounts,
  serverId,
  onChoose,
  onClose,
  opensOver = false,
}: {
  accounts: ModelPickerAccounts;
  serverId: string | null;
  onChoose: (agentId: string, accountId: string) => void;
  /** Closes the picker. */
  onClose: () => void;
  /** The picker is a sheet, and the dialog opens over it. */
  opensOver?: boolean;
}) {
  const { t } = useTranslation();
  const overlayParentLayer = useCurrentOverlayLayer();
  const { agentId } = accounts;
  const add = useCallback(() => {
    if (!serverId) return;
    if (!opensOver) onClose();
    openAccountDialog({
      kind: "add",
      serverId,
      agent: agentId,
      overlayParentLayer: opensOver ? overlayParentLayer : 0,
    });
  }, [agentId, onClose, opensOver, overlayParentLayer, serverId]);
  const manage = useCallback(() => {
    if (!serverId) return;
    onClose();
    openAccountsSettings(serverId);
  }, [onClose, serverId]);
  return (
    <View style={styles.bar} testID="model-accounts">
      {accounts.items.map((account) => (
        <AccountButton
          key={account.id}
          agentId={agentId}
          id={account.id}
          name={account.name}
          selected={account.id === accounts.shownId}
          onPress={onChoose}
        />
      ))}
      {accounts.canAdd ? (
        <>
          <Button
            size="sm"
            variant="ghost"
            leftIcon={Plus}
            onPress={add}
            testID="model-account-add"
          >
            {t("providerAccounts.add")}
          </Button>
          <Button size="sm" variant="ghost" onPress={manage} testID="model-accounts-manage">
            {t("providerAccounts.manage")}
          </Button>
        </>
      ) : null}
    </View>
  );
}

function AccountButton({
  agentId,
  id,
  name,
  selected,
  onPress,
}: {
  agentId: string;
  id: string;
  name: string;
  selected: boolean;
  onPress: (agentId: string, accountId: string) => void;
}) {
  const handlePress = useCallback(() => onPress(agentId, id), [agentId, id, onPress]);
  return (
    <Button
      size="sm"
      variant={selected ? "secondary" : "ghost"}
      accessibilityState={selected ? SELECTED : NOT_SELECTED}
      aria-pressed={selected}
      onPress={handlePress}
      testID={`model-account-${id}`}
    >
      {name}
    </Button>
  );
}

const SELECTED = { selected: true };
const NOT_SELECTED = { selected: false };

const styles = StyleSheet.create((theme) => ({
  bar: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[1],
    paddingHorizontal: theme.spacing[2],
    paddingVertical: theme.spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
}));
