import { SIGN_IN_AGENTS } from "@getpaseo/protocol/provider-accounts";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { AdaptiveModalSheet } from "@/components/adaptive-modal-sheet";
import { Button } from "@/components/ui/button";
import { Field, FormTextInput } from "@/components/ui/form-field";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { OverlayLayerProvider } from "@/lib/overlay-root";
import { useHostRuntimeClient } from "@/runtime/host-runtime";
import { copyToClipboard } from "@/utils/copy-to-clipboard";
import { openExternalUrl } from "@/utils/open-external-url";
import { requireSuccess, useAccountErrorText, useProviderAccounts } from "./data";
import { accountLabel, agentLabel, serviceName, shortAccountName } from "./names";
import { useSignIn, type SignInTarget, type SignInView } from "./sign-in";
import { closeAccountDialog, useAccountDialogStore, type AccountDialogRequest } from "./store";

type Way = "subscription" | "key";

interface Draft {
  agent: string;
  way: Way;
  name: string;
  key: string;
  baseUrl: string;
}

/** Mounted once at the root: the picker and the chat that open the dialog may be gone behind it. */
export function AccountDialogHost() {
  const request = useAccountDialogStore((state) => state.request);
  if (!request) return null;
  return (
    <OverlayLayerProvider layer={request.overlayParentLayer ?? 0}>
      <AccountDialog key={request.id} request={request} />
    </OverlayLayerProvider>
  );
}

function AccountDialog({ request }: { request: AccountDialogRequest }) {
  const { serverId } = request;
  const { refresh } = useProviderAccounts(serverId);
  const [target, setTarget] = useState<SignInTarget | null>(
    request.kind === "signIn"
      ? { agent: request.account.agent, accountId: request.account.id }
      : null,
  );
  const [draft, setDraft] = useState<Draft | null>(null);
  const { onDone } = request;
  const saved = useCallback(
    (accountId: string) => {
      void refresh();
      closeAccountDialog();
      onDone?.(accountId);
    },
    [onDone, refresh],
  );
  const signedIn = useCallback(
    (accountId: string) => {
      void refresh();
      if (!onDone) return;
      closeAccountDialog();
      onDone(accountId);
    },
    [onDone, refresh],
  );
  const back = useCallback(() => setTarget(null), []);

  if (target) {
    return (
      <SignInDialog
        serverId={serverId}
        target={target}
        name={signInName(request, draft)}
        onSignedIn={signedIn}
        onBack={request.kind === "add" ? back : undefined}
      />
    );
  }
  if (request.kind === "add") {
    return (
      <AddAccountDialog
        serverId={serverId}
        agent={request.agent}
        draft={draft}
        onDraft={setDraft}
        onSignIn={setTarget}
        onSaved={saved}
      />
    );
  }
  return request.kind === "signIn" ? null : <EditAccountDialog request={request} onSaved={saved} />;
}

/** What the account is called where that says something: the agent's own has no name. */
function signInName(request: AccountDialogRequest, draft: Draft | null): string {
  if (request.kind === "add") return draft?.name ?? "";
  return request.account.kind === "own" ? "" : shortAccountName(request.account);
}

interface DialogProps {
  title: string;
  children?: ReactNode;
  /** What is wrong, above the buttons. */
  problem?: string | null;
  /** Null where closing is all there is to do. */
  cancelLabel?: string | null;
  onCancel?: () => void;
  confirmLabel?: string;
  onConfirm: () => void;
  confirmTestID?: string;
  disabled?: boolean;
  loading?: boolean;
}

/** The buttons and what is wrong are in the footer, so that a small screen always shows them. */
function Dialog({
  title,
  children,
  problem,
  cancelLabel,
  onCancel = closeAccountDialog,
  confirmLabel,
  onConfirm,
  confirmTestID = "account-dialog-confirm",
  disabled,
  loading,
}: DialogProps) {
  const { t } = useTranslation();
  const header = useMemo(() => ({ title, titleTestID: "account-dialog-title" }), [title]);
  const footer = useMemo(
    () => (
      <View style={styles.footer} accessibilityLiveRegion="polite">
        {problem ? (
          <Text accessibilityRole="alert" style={styles.problem} testID="account-dialog-problem">
            {problem}
          </Text>
        ) : null}
        <View style={styles.actions}>
          {cancelLabel === null ? null : (
            <Button
              style={styles.action}
              variant="secondary"
              onPress={onCancel}
              testID="account-dialog-cancel"
            >
              {cancelLabel ?? t("common.actions.cancel")}
            </Button>
          )}
          {confirmLabel ? (
            <Button
              style={styles.action}
              variant="default"
              onPress={onConfirm}
              disabled={disabled}
              loading={loading}
              testID={confirmTestID}
            >
              {confirmLabel}
            </Button>
          ) : null}
        </View>
      </View>
    ),
    [cancelLabel, confirmLabel, confirmTestID, disabled, loading, onCancel, onConfirm, problem, t],
  );
  return (
    <AdaptiveModalSheet
      visible
      header={header}
      footer={footer}
      onClose={closeAccountDialog}
      desktopMaxWidth={480}
    >
      <View style={styles.body} accessibilityLiveRegion="polite" testID="account-dialog">
        {children}
      </View>
    </AdaptiveModalSheet>
  );
}

/** Saves something on the host, and says what kept it from it. */
function useSave(run: () => Promise<void>) {
  const errorText = useAccountErrorText();
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useCallback(() => {
    if (saving) return;
    setSaving(true);
    setProblem(null);
    void (async () => {
      try {
        await run();
      } catch (error) {
        setProblem(errorText(error));
        setSaving(false);
      }
    })();
  }, [errorText, run, saving]);
  return { save, saving, problem };
}

function useClient(serverId: string) {
  const client = useHostRuntimeClient(serverId);
  const { t } = useTranslation();
  return useCallback(() => {
    if (!client) throw new Error(t("workspace.terminal.hostDisconnected"));
    return client;
  }, [client, t]);
}

function AddAccountDialog({
  serverId,
  agent: givenAgent,
  draft,
  onDraft,
  onSignIn,
  onSaved,
}: {
  serverId: string;
  agent?: string;
  /** What was typed before a sign-in that came back here. */
  draft: Draft | null;
  onDraft: (draft: Draft) => void;
  onSignIn: (target: SignInTarget) => void;
  onSaved: (accountId: string) => void;
}) {
  const { t } = useTranslation();
  const getClient = useClient(serverId);
  const { agents } = useProviderAccounts(serverId);
  const offered = agents.length > 0 ? agents : SIGN_IN_AGENTS;
  const [chosen, setAgent] = useState(draft?.agent ?? givenAgent ?? null);
  const agent = chosen ?? offered[0]!;
  const [way, setWay] = useState<Way>(draft?.way ?? "subscription");
  const [name, setName] = useState(draft?.name ?? "");
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const { save, saving, problem } = useSave(
    useCallback(async () => {
      const label = accountLabel(agent, name);
      if (way === "subscription") {
        onDraft({ agent, way, name: name.trim(), key: "", baseUrl: "" });
        onSignIn({ agent, label });
        return;
      }
      const address = baseUrl.trim();
      const { accountId } = requireSuccess(
        await getClient().addProviderKeyAccount({
          agent,
          label,
          key,
          ...(address ? { baseUrl: address } : {}),
        }),
      );
      onSaved(accountId ?? "");
    }, [agent, baseUrl, getClient, key, name, onDraft, onSaved, onSignIn, way]),
  );
  const agentOptions = useMemo(
    () =>
      offered.map((value) => ({
        value,
        label: agentLabel(value),
        testID: `account-agent-${value}`,
      })),
    [offered],
  );
  const wayOptions = useMemo(
    () => [
      {
        value: "subscription" as const,
        label: t(`providerAccounts.subscription.${agent === "codex" ? "codex" : "claude"}`),
        testID: "account-way-subscription",
      },
      { value: "key" as const, label: t("providerAccounts.apiKey"), testID: "account-way-key" },
    ],
    [agent, t],
  );
  const incomplete = !name.trim() || (way === "key" && !key.trim());

  return (
    <Dialog
      title={t("providerAccounts.add")}
      problem={problem}
      confirmLabel={way === "key" ? t("providerAccounts.add") : t("providerAccounts.continue")}
      onConfirm={save}
      disabled={incomplete || saving}
      loading={saving && way === "key"}
    >
      {givenAgent || offered.length < 2 ? null : (
        <Field label={t("providerAccounts.agent")}>
          <SegmentedControl options={agentOptions} value={agent} onValueChange={setAgent} fill />
        </Field>
      )}
      <Field
        label={t("providerAccounts.signInWith")}
        hint={way === "subscription" ? t("providerAccounts.subscriptionHint") : undefined}
      >
        <SegmentedControl options={wayOptions} value={way} onValueChange={setWay} fill />
      </Field>
      <NameField initialValue={name} onChange={setName} onSubmit={save} />
      {way === "key" ? (
        <KeyFields
          initialBaseUrl=""
          onKey={setKey}
          onBaseUrl={setBaseUrl}
          onSubmit={save}
          agent={agent}
        />
      ) : null}
    </Dialog>
  );
}

function EditAccountDialog({
  request,
  onSaved,
}: {
  request: Extract<AccountDialogRequest, { kind: "rename" | "key" }>;
  onSaved: (accountId: string) => void;
}) {
  const { t } = useTranslation();
  const { account, kind, serverId } = request;
  const getClient = useClient(serverId);
  const [name, setName] = useState(() => shortAccountName(account));
  const [key, setKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(account.baseUrl ?? "");
  const { save, saving, problem } = useSave(
    useCallback(async () => {
      const change =
        kind === "rename"
          ? { label: accountLabel(account.agent, name) }
          : { key, baseUrl: baseUrl.trim() || null };
      requireSuccess(await getClient().updateProviderAccount({ accountId: account.id, ...change }));
      onSaved(account.id);
    }, [account, baseUrl, getClient, key, kind, name, onSaved]),
  );
  const incomplete = kind === "rename" ? !name.trim() : !key.trim();
  const title =
    kind === "rename"
      ? t("providerAccounts.renameTitle", { name: shortAccountName(account) })
      : t("providerAccounts.replaceKeyTitle", { name: shortAccountName(account) });
  return (
    <Dialog
      title={title}
      problem={problem}
      confirmLabel={t("providerAccounts.save")}
      onConfirm={save}
      disabled={incomplete || saving}
      loading={saving}
    >
      {kind === "rename" ? (
        <NameField initialValue={name} onChange={setName} onSubmit={save} />
      ) : (
        <KeyFields
          initialBaseUrl={account.baseUrl ?? ""}
          onKey={setKey}
          onBaseUrl={setBaseUrl}
          onSubmit={save}
          agent={account.agent}
        />
      )}
    </Dialog>
  );
}

function NameField({
  initialValue,
  onChange,
  onSubmit,
}: {
  initialValue: string;
  onChange: (name: string) => void;
  onSubmit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Field label={t("providerAccounts.name")}>
      <FormTextInput
        initialValue={initialValue}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        placeholder={t("providerAccounts.namePlaceholder")}
        maxLength={60}
        accessibilityLabel={t("providerAccounts.name")}
        testID="account-name"
      />
    </Field>
  );
}

const DEFAULT_ADDRESS: Record<string, string> = {
  claude: "https://api.anthropic.com",
  codex: "https://api.openai.com/v1",
};

function KeyFields({
  agent,
  initialBaseUrl,
  onKey,
  onBaseUrl,
  onSubmit,
}: {
  agent: string;
  initialBaseUrl: string;
  onKey: (key: string) => void;
  onBaseUrl: (baseUrl: string) => void;
  onSubmit: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Field label={t("providerAccounts.key")}>
        <FormTextInput
          initialValue=""
          onChangeText={onKey}
          onSubmitEditing={onSubmit}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          accessibilityLabel={t("providerAccounts.key")}
          testID="account-key"
        />
      </Field>
      <Field label={t("providerAccounts.baseUrl")}>
        <FormTextInput
          initialValue={initialBaseUrl}
          onChangeText={onBaseUrl}
          onSubmitEditing={onSubmit}
          placeholder={DEFAULT_ADDRESS[agent]}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          accessibilityLabel={t("providerAccounts.baseUrl")}
          testID="account-base-url"
        />
      </Field>
    </>
  );
}

function SignInDialog({
  serverId,
  target,
  name,
  onSignedIn,
  onBack,
}: {
  serverId: string;
  target: SignInTarget;
  name: string;
  onSignedIn: (accountId: string) => void;
  /** To the form, where its values may be what is wrong. */
  onBack?: () => void;
}) {
  const { t } = useTranslation();
  const errorText = useAccountErrorText();
  const client = useHostRuntimeClient(serverId);
  const view = useSignIn(client, target, onSignedIn);
  const [code, setCode] = useState("");
  const { signIn, failure, submit } = view;
  const send = useCallback(() => submit(code), [code, submit]);
  const service = serviceName(target.agent);

  let actions: Omit<DialogProps, "title">;
  if (signIn?.status === "done") {
    actions = {
      cancelLabel: null,
      confirmLabel: t("providerAccounts.done"),
      onConfirm: closeAccountDialog,
      confirmTestID: "account-dialog-done",
    };
  } else if (failure) {
    actions = {
      problem: errorText(failure),
      ...(onBack ? { cancelLabel: t("providerAccounts.back"), onCancel: onBack } : {}),
      confirmLabel: t("providerAccounts.tryAgain"),
      onConfirm: view.retry,
    };
  } else {
    let problem: string | null = null;
    if (signIn?.codeRefused || view.invalid) problem = t("providerAccounts.codeIncomplete");
    else if (view.problem) problem = t("providerAccounts.notReachable");
    const takesCode = signIn?.status === "waiting" && !signIn.userCode;
    actions = {
      problem,
      confirmLabel: takesCode ? t("providerAccounts.signIn") : undefined,
      onConfirm: send,
      disabled: !code.trim(),
    };
  }
  return (
    <Dialog title={t("providerAccounts.signInTitle", { service })} {...actions}>
      <SignInStep view={view} service={service} name={name} onCode={setCode} onSubmit={send} />
    </Dialog>
  );
}

/** What to do now: open the page, type its code there, or paste the one it shows. */
function SignInStep({
  view,
  service,
  name,
  onCode,
  onSubmit,
}: {
  view: SignInView;
  service: string;
  name: string;
  onCode: (code: string) => void;
  onSubmit: () => void;
}) {
  const { t } = useTranslation();
  const { signIn, link, failure } = view;
  const userCode = signIn?.userCode;
  const open = useCallback(() => {
    if (link) void openExternalUrl(link);
  }, [link]);
  const copyLink = useCallback(() => void copyToClipboard(link ?? ""), [link]);
  const copyCode = useCallback(() => void copyToClipboard(userCode ?? ""), [userCode]);

  if (failure) return null;
  if (signIn?.status === "done") {
    return (
      <Text style={styles.text} testID="account-dialog-signed-in">
        {t(name ? "providerAccounts.signedInAs" : "providerAccounts.signedInTo", { service, name })}
      </Text>
    );
  }
  if (!link || signIn?.status !== "waiting") {
    return (
      <View style={styles.wait}>
        <LoadingSpinner size="small" color={styles.hint.color} />
        <Text style={styles.hint}>
          {signIn?.status === "checking"
            ? t("providerAccounts.checking")
            : t("providerAccounts.gettingLink")}
        </Text>
      </View>
    );
  }
  const page = new URL(link).hostname;
  return (
    <>
      <Text style={styles.text}>
        {t(userCode ? "providerAccounts.typeCodeThere" : "providerAccounts.signInThere", {
          service,
        })}
      </Text>
      {userCode ? (
        <View style={styles.code}>
          <Text selectable style={styles.codeText} testID="account-user-code">
            {userCode}
          </Text>
          <Button variant="secondary" onPress={copyCode} testID="account-copy-code">
            {t("providerAccounts.copyCode")}
          </Button>
        </View>
      ) : null}
      <View style={styles.links}>
        <Button
          style={styles.link}
          variant={userCode ? "default" : "secondary"}
          onPress={open}
          testID="account-open-page"
        >
          {t("providerAccounts.openPage", { page })}
        </Button>
        <Button
          style={styles.link}
          variant="secondary"
          onPress={copyLink}
          testID="account-copy-link"
        >
          {t("providerAccounts.copyLink")}
        </Button>
      </View>
      {userCode ? (
        <Text style={styles.hint}>{t("providerAccounts.waitingThere")}</Text>
      ) : (
        <Field label={t("providerAccounts.code")}>
          <FormTextInput
            initialValue=""
            onChangeText={onCode}
            onSubmitEditing={onSubmit}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            accessibilityLabel={t("providerAccounts.code")}
            testID="account-code"
          />
        </Field>
      )}
    </>
  );
}

const styles = StyleSheet.create((theme) => ({
  body: {
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[2],
  },
  footer: {
    flex: 1,
    gap: theme.spacing[3],
  },
  actions: {
    flexDirection: "row",
    gap: theme.spacing[2],
  },
  action: {
    flex: 1,
  },
  // Below each other where the page's address leaves no room beside it.
  links: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  link: {
    flexGrow: 1,
    flexShrink: 0,
  },
  wait: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  text: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    lineHeight: 20,
  },
  hint: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
  },
  problem: {
    color: theme.colors.statusDanger,
    fontSize: theme.fontSize.base,
  },
  code: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
  },
  codeText: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize["2xl"],
    fontWeight: theme.fontWeight.semibold,
    letterSpacing: 2,
  },
}));
