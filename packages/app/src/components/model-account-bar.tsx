import { useCallback } from "react";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import type { ModelPickerAccounts } from "@/components/model-browser-panes-view";
import { Button } from "@/components/ui/button";

/** The accounts of one agent, above its models. */
export function ModelAccountBar({
  accounts,
  onChoose,
}: {
  accounts: ModelPickerAccounts;
  onChoose: (agentId: string, accountId: string) => void;
}) {
  return (
    <View style={styles.bar} testID="model-accounts">
      {accounts.items.map((account) => (
        <AccountButton
          key={account.id}
          agentId={accounts.agentId}
          id={account.id}
          name={account.name}
          selected={account.id === accounts.shownId}
          onPress={onChoose}
        />
      ))}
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
