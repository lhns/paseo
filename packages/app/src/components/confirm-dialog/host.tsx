import { useCallback, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { Button } from "@/components/ui/button";
import { isWeb } from "@/constants/platform";
import { settleConfirm, useConfirmStore, type ConfirmRequest } from "./store";

/**
 * Draws what `confirmDialog` asks in the web and desktop app, in place of the platform's box.
 * Mounted at the root, so that a dialog outlives the screen that asked.
 */
export function ConfirmDialogHost() {
  useEffect(() => {
    if (!isWeb) return;
    useConfirmStore.setState({ active: true });
    return () => useConfirmStore.setState({ active: false });
  }, []);
  const request = useConfirmStore((state) => state.queue[0]);
  return request ? <ConfirmDialog key={request.id} request={request} /> : null;
}

function ConfirmDialog({ request }: { request: ConfirmRequest }) {
  const { t } = useTranslation();
  const cancel = useCallback(() => settleConfirm(request, false), [request]);
  const confirm = useCallback(() => settleConfirm(request, true), [request]);
  const header = useMemo(
    () => ({ title: request.title, titleTestID: "confirm-dialog-title" }),
    [request.title],
  );

  return (
    <AdaptiveModalSheet
      visible
      onClose={cancel}
      header={header}
      desktopMaxWidth={440}
      testID="confirm-dialog"
    >
      <Text style={styles.message} testID="confirm-dialog-message">
        {request.message}
      </Text>
      <View style={styles.actions}>
        <Button
          style={styles.action}
          variant="secondary"
          onPress={cancel}
          testID="confirm-dialog-cancel"
        >
          {request.cancelLabel ?? t("common.actions.cancel")}
        </Button>
        <Button
          style={styles.action}
          variant={request.destructive ? "destructive" : "default"}
          onPress={confirm}
          testID="confirm-dialog-confirm"
        >
          {request.confirmLabel ?? t("common.actions.confirm")}
        </Button>
      </View>
    </AdaptiveModalSheet>
  );
}

const styles = StyleSheet.create((theme) => ({
  message: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    lineHeight: 20,
  },
  actions: {
    flexDirection: "row",
    gap: theme.spacing[3],
    marginTop: theme.spacing[2],
  },
  action: {
    flex: 1,
  },
}));
