import type { ProviderAccountError } from "@getpaseo/protocol/provider-accounts";
import type pino from "pino";
import type { ProviderAccounts } from "../../agent/provider-accounts/index.js";
import { AccountError } from "../../agent/provider-accounts/sign-in.js";
import type { SessionInboundMessage, SessionOutboundMessage } from "../../messages.js";

export interface ProviderAccountsSessionOptions {
  emit(message: SessionOutboundMessage): void;
  /** Absent in sessions that serve no accounts. */
  accounts: ProviderAccounts | undefined;
  logger: Pick<pino.Logger, "error">;
}

/** Answers provider.account.*. Its requests hold keys and codes, so none of them is logged. */
export class ProviderAccountsSession {
  constructor(private readonly options: ProviderAccountsSessionOptions) {}

  dispatch(msg: SessionInboundMessage): Promise<void> | undefined {
    const { accounts } = this.options;
    if (!accounts || !msg.type.startsWith("provider.account.")) return undefined;
    return this.dispatchAccount(msg, accounts) ?? this.dispatchSignIn(msg, accounts);
  }

  private dispatchAccount(
    msg: SessionInboundMessage,
    accounts: ProviderAccounts,
  ): Promise<void> | undefined {
    const { emit } = this.options;
    const { requestId } = msg as { requestId: string };
    switch (msg.type) {
      case "provider.account.list.request":
        return this.answer(
          async () => {
            const payload = { ...(await accounts.list({ refresh: msg.refresh })), error: null };
            emit({ type: "provider.account.list.response", payload: { ...payload, requestId } });
          },
          (error) =>
            emit({
              type: "provider.account.list.response",
              payload: { accounts: [], agents: [], error, requestId },
            }),
        );
      case "provider.account.add_key.request": {
        const reply = (accountId: string | null, error: ProviderAccountError | null) =>
          emit({
            type: "provider.account.add_key.response",
            payload: { accountId, error, requestId },
          });
        return this.answer(
          async () => reply(await accounts.addKey(msg), null),
          (error) => reply(null, error),
        );
      }
      case "provider.account.update.request": {
        const reply = (error: ProviderAccountError | null) =>
          emit({ type: "provider.account.update.response", payload: { error, requestId } });
        return this.answer(async () => {
          await accounts.update(msg);
          reply(null);
        }, reply);
      }
      case "provider.account.delete.request": {
        const reply = (error: ProviderAccountError | null) =>
          emit({ type: "provider.account.delete.response", payload: { error, requestId } });
        return this.answer(async () => {
          await accounts.delete(msg.accountId);
          reply(null);
        }, reply);
      }
      default:
        return undefined;
    }
  }

  private dispatchSignIn(
    msg: SessionInboundMessage,
    accounts: ProviderAccounts,
  ): Promise<void> | undefined {
    const { emit } = this.options;
    const { requestId } = msg as { requestId: string };
    switch (msg.type) {
      case "provider.account.sign_in.start.request":
        return this.answer(
          async () => {
            const signIn = (await accounts.startSignIn(msg)).view();
            emit({
              type: "provider.account.sign_in.start.response",
              payload: { signIn, error: null, requestId },
            });
          },
          (error) =>
            emit({
              type: "provider.account.sign_in.start.response",
              payload: { signIn: null, error, requestId },
            }),
        );
      case "provider.account.sign_in.get_state.request":
        return this.answer(
          async () =>
            emit({
              type: "provider.account.sign_in.get_state.response",
              payload: { signIn: accounts.signIn(msg.signInId).view(), error: null, requestId },
            }),
          (error) =>
            emit({
              type: "provider.account.sign_in.get_state.response",
              payload: { signIn: null, error, requestId },
            }),
        );
      case "provider.account.sign_in.submit_code.request":
        return this.answer(
          async () =>
            emit({
              type: "provider.account.sign_in.submit_code.response",
              payload: {
                signIn: accounts.submitCode(msg.signInId, msg.code).view(),
                error: null,
                requestId,
              },
            }),
          (error) =>
            emit({
              type: "provider.account.sign_in.submit_code.response",
              payload: { signIn: null, error, requestId },
            }),
        );
      case "provider.account.sign_in.cancel.request": {
        const reply = (error: ProviderAccountError | null) =>
          emit({ type: "provider.account.sign_in.cancel.response", payload: { error, requestId } });
        return this.answer(async () => {
          await accounts.signIn(msg.signInId).cancel();
          reply(null);
        }, reply);
      }
      default:
        return undefined;
    }
  }

  private async answer(
    run: () => Promise<void>,
    fail: (error: ProviderAccountError) => void,
  ): Promise<void> {
    try {
      await run();
    } catch (error) {
      if (error instanceof AccountError) return fail(error.toWire());
      this.options.logger.error({ err: error }, "Provider account request failed");
      fail({ code: "failed", message: "That didn't work. Try again." });
    }
  }
}
