import {
  allowedSignInLink,
  isSignInAgent,
  readPastedSecret,
  type ProviderSignIn,
} from "@getpaseo/protocol/provider-accounts";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { AccountRequestError, requireSuccess } from "./data";

const LOOK_AGAIN_MS = 1000;

export type SignInTarget = { agent: string } & ({ accountId: string } | { label: string });

export interface SignInView {
  /** Null until the host has started it. */
  signIn: ProviderSignIn | null;
  /** The vendor's page, once more checked here: the host only chooses which of its pages. */
  link: string | null;
  /** Why it is over without a sign-in. */
  failure: unknown;
  /** Why the host couldn't be asked just now. It is asked again. */
  problem: unknown;
  /** What was typed isn't a code. */
  invalid: boolean;
  submit: (code: string) => void;
  retry: () => void;
}

type Client = Pick<
  DaemonClient,
  "startProviderSignIn" | "getProviderSignIn" | "submitProviderSignInCode" | "cancelProviderSignIn"
>;

/** Starts a sign-in on the host, follows it, and ends it when the dialog goes. */
export function useSignIn(
  client: Client | null,
  target: SignInTarget,
  onDone: (accountId: string) => void,
): SignInView {
  const [attempt, setAttempt] = useState(0);
  const [signIn, setSignIn] = useState<ProviderSignIn | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [invalid, setInvalid] = useState(false);
  const targetRef = useRef(target);
  // Reconnecting gives another client, which must not start another sign-in.
  const clientRef = useRef(client);
  clientRef.current = client;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const idRef = useRef<string | null>(null);
  /** An answer that was on its way before a code was sent says nothing about it. */
  const sentRef = useRef(0);

  useEffect(() => {
    let gone = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    idRef.current = null;
    const look = async () => {
      const sent = sentRef.current;
      try {
        const current = clientRef.current;
        if (!current) throw new Error("not connected");
        const id = idRef.current;
        const found = requireSuccess(
          id === null
            ? await current.startProviderSignIn(targetRef.current)
            : await current.getProviderSignIn(id),
        ).signIn;
        if (!found) throw new Error("no sign-in");
        idRef.current = found.id;
        if (gone) {
          void current.cancelProviderSignIn(found.id).catch(() => undefined);
          return;
        }
        setProblem(null);
        if (sent === sentRef.current) setSignIn(found);
        if (found.status === "done") {
          onDoneRef.current(found.accountId ?? "");
          return;
        }
        if (found.status === "failed") {
          setFailure(found.error ? new AccountRequestError(found.error) : new Error("failed"));
          return;
        }
      } catch (error) {
        if (gone) return;
        // Without an id nothing runs; what the host doesn't know has ended.
        if (idRef.current === null || error instanceof AccountRequestError) {
          setFailure(error);
          return;
        }
        setProblem(error);
      }
      timer = setTimeout(look, LOOK_AGAIN_MS);
    };
    void look();
    return () => {
      gone = true;
      clearTimeout(timer);
      const id = idRef.current;
      // One that is over is left alone by the host.
      if (id) void clientRef.current?.cancelProviderSignIn(id).catch(() => undefined);
    };
  }, [attempt]);

  const submit = useCallback((text: string) => {
    const id = idRef.current;
    const code = readPastedSecret(text);
    setInvalid(!code);
    if (!id || !code) return;
    sentRef.current += 1;
    void (async () => {
      try {
        const result = await clientRef.current?.submitProviderSignInCode(id, code);
        if (result) setSignIn(requireSuccess(result).signIn);
      } catch (error) {
        setProblem(error);
      }
    })();
  }, []);
  const retry = useCallback(() => {
    setSignIn(null);
    setFailure(null);
    setProblem(null);
    setInvalid(false);
    setAttempt((current) => current + 1);
  }, []);

  const link =
    signIn?.link && isSignInAgent(signIn.agent)
      ? allowedSignInLink(signIn.agent, signIn.link)
      : null;
  return { signIn, link, failure, problem, invalid, submit, retry };
}
