import { isSignInError, type ProviderAccount } from "@getpaseo/protocol/provider-accounts";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { AppearanceText as Text } from "@/appearance/text";
import { Button } from "@/components/ui/button";
import { resendMessage } from "@/composer/resend";
import { useSessionStore } from "@/stores/session-store";
import type { StreamItem, UserMessageItem } from "@/types/stream";
import { useAccountErrorText, useCanManageAccounts, useProviderAccounts } from "./data";
import { serviceName, shortAccountName } from "./names";
import { openAccountDialog } from "./store";

const ERROR_PREFIX = "[System Error] ";
const NO_ITEMS: readonly StreamItem[] = [];

interface ChatError {
  serverId: string;
  agentId: string;
  itemId: string;
  text: string;
  /** The message as it is without this notice. */
  children: ReactNode;
}

/**
 * In the chat, in place of what a turn failed with for want of a sign-in: a sentence, the way to
 * sign in, and then the message once more.
 */
export function ChatSignInNotice(props: ChatError) {
  return props.text.startsWith(ERROR_PREFIX) ? <ErrorNotice {...props} /> : props.children;
}

function ErrorNotice({ serverId, agentId, itemId, text, children }: ChatError) {
  const { accounts } = useProviderAccounts(serverId);
  const provider = useSessionStore(
    (state) => state.sessions[serverId]?.agents.get(agentId)?.provider,
  );
  const account = accounts?.find((entry) => entry.id === provider);
  if (!account || !isSignInError(account.agent, text)) return children;
  return <SignInNotice serverId={serverId} agentId={agentId} itemId={itemId} account={account} />;
}

/** The message whose turn failed, and whether nothing was sent since. */
function useFailedMessage(serverId: string, agentId: string, itemId: string) {
  const tail = useSessionStore((state) => state.sessions[serverId]?.agentStreamTail.get(agentId));
  const head = useSessionStore((state) => state.sessions[serverId]?.agentStreamHead.get(agentId));
  return useMemo(() => {
    const items = [...(tail ?? NO_ITEMS), ...(head ?? NO_ITEMS)];
    const index = items.findIndex((item) => item.id === itemId);
    const isMessage = (item: StreamItem): item is UserMessageItem => item.kind === "user_message";
    return {
      message: items.slice(0, Math.max(index, 0)).findLast(isMessage),
      latest: index >= 0 && !items.slice(index).some(isMessage),
    };
  }, [head, itemId, tail]);
}

function SignInNotice({
  serverId,
  agentId,
  itemId,
  account,
}: {
  serverId: string;
  agentId: string;
  itemId: string;
  account: ProviderAccount;
}) {
  const { t } = useTranslation();
  const canManage = useCanManageAccounts(serverId);
  const errorText = useAccountErrorText();
  const { refresh } = useProviderAccounts(serverId);
  const { message, latest } = useFailedMessage(serverId, agentId, itemId);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // What was read before the turn failed doesn't know of it.
  const [fresh, setFresh] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    if (latest) void refresh().then(() => alive.current && setFresh(true));
    return () => {
      alive.current = false;
    };
  }, [latest, refresh]);

  const service = serviceName(account.agent);
  const name = shortAccountName(account);
  const isKey = account.kind === "api_key";
  // An entry without a sign-in of its own uses the agent's.
  const own = account.kind === "own" || account.kind === "shared";
  const signedIn = fresh && account.signedIn === true;

  const resend = useCallback(async () => {
    if (!message) return;
    setSending(true);
    setProblem(null);
    try {
      await resendMessage(serverId, agentId, message);
    } catch (error) {
      setProblem(errorText(error));
    }
    setSending(false);
  }, [agentId, errorText, message, serverId]);
  const signIn = useCallback(() => {
    const target: ProviderAccount =
      account.kind === "shared" ? { ...account, id: account.agent, kind: "own" } : account;
    openAccountDialog({
      kind: isKey ? "key" : "signIn",
      serverId,
      account: target,
      onDone: () => void resend(),
    });
  }, [account, isKey, resend, serverId]);
  const handleResend = useCallback(() => void resend(), [resend]);

  if (!latest) {
    return (
      <Text style={styles.hint} testID="chat-sign-in-past">
        {t("providerAccounts.notice.past", { service })}
      </Text>
    );
  }
  let title = t(own ? "providerAccounts.notice.missingOwn" : "providerAccounts.notice.missing", {
    service,
    name,
  });
  if (isKey) title = t("providerAccounts.notice.keyRefused", { service, name });
  else if (signedIn)
    title = t(own ? "providerAccounts.signedInTo" : "providerAccounts.signedInAs", {
      service,
      name,
    });
  let action: ReactNode = null;
  if (signedIn || sending) {
    action = (
      <Button
        size="sm"
        variant="default"
        onPress={handleResend}
        disabled={sending || !message}
        testID="chat-send-again"
      >
        {t(sending ? "providerAccounts.notice.sending" : "providerAccounts.notice.sendAgain")}
      </Button>
    );
  } else if (canManage) {
    action = (
      <Button size="sm" variant="default" onPress={signIn} testID="chat-sign-in">
        {t(isKey ? "providerAccounts.replaceKey" : "providerAccounts.signIn")}
      </Button>
    );
  }
  return (
    <View style={styles.card} accessibilityLiveRegion="polite" testID="chat-sign-in-notice">
      <Text style={styles.title}>{title}</Text>
      {action && !signedIn && message ? (
        <Text style={styles.hint}>{t("providerAccounts.notice.resent")}</Text>
      ) : null}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {action ? <View style={styles.actions}>{action}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  card: {
    gap: theme.spacing[2],
    marginVertical: theme.spacing[2],
    padding: theme.spacing[4],
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.lg,
    backgroundColor: theme.colors.surface1,
  },
  title: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    fontWeight: theme.fontWeight.medium,
  },
  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
  },
  problem: {
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.sm,
  },
  actions: {
    flexDirection: "row",
    marginTop: theme.spacing[1],
  },
}));
