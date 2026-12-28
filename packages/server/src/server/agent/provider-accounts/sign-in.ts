import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import type { ProviderAccountError, ProviderSignIn } from "@getpaseo/protocol/provider-accounts";
import { terminateWithTreeKill } from "../../../utils/tree-kill.js";
import { readSignInOutput, requireSignInAgent, wantsAnotherCode } from "./sign-in-output.js";

const MAX_OUTPUT = 256 * 1024;

export interface SignInTimes {
  /** For the whole sign-in: as long as the vendors' codes last. */
  lifetimeMs: number;
  /** For the vendor's answer to a code. */
  checkingMs: number;
}
export const SIGN_IN_TIMES: SignInTimes = { lifetimeMs: 15 * 60_000, checkingMs: 60_000 };

export class AccountError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AccountError";
  }

  toWire(): ProviderAccountError {
    return { code: this.code, message: this.message };
  }
}

export interface SignInRun {
  agent: string;
  spawn(): Promise<ChildProcess>;
  /** Called once the command ended well. Returns the account that is signed in, or throws. */
  finish(): Promise<string>;
  /** Called when it is over, however it ended. */
  cleanUp(succeeded: boolean): Promise<void>;
  onEnd?(): void;
}

/**
 * One run of a vendor's own login command. What it prints is never logged or passed on, but for
 * its link and its code.
 */
export class SignIn {
  readonly id = randomBytes(16).toString("hex");
  readonly over: Promise<void>;
  private status: ProviderSignIn["status"] = "starting";
  private output = "";
  private sinceCode = "";
  private link?: string;
  private userCode?: string;
  private codeRefused = false;
  private accountId?: string;
  private error?: ProviderAccountError;
  private child: ChildProcess | null = null;
  private checking?: NodeJS.Timeout;
  private readonly aborted: Promise<never>;
  private abort!: (error: AccountError) => void;

  constructor(
    private readonly run: SignInRun,
    private readonly times: SignInTimes = SIGN_IN_TIMES,
  ) {
    this.aborted = new Promise<never>((_, reject) => {
      this.abort = reject;
    });
    this.aborted.catch(() => undefined);
    this.over = this.perform();
  }

  get ended(): boolean {
    return this.status === "done" || this.status === "failed";
  }

  view(): ProviderSignIn {
    const waiting = this.status === "waiting";
    return {
      id: this.id,
      agent: this.run.agent,
      status: this.status,
      ...(waiting && this.link ? { link: this.link } : {}),
      ...(waiting && this.userCode ? { userCode: this.userCode } : {}),
      ...(waiting && this.codeRefused ? { codeRefused: true } : {}),
      ...(this.accountId ? { accountId: this.accountId } : {}),
      ...(this.error ? { error: this.error } : {}),
    };
  }

  submitCode(code: string): void {
    // A page that gives the code to type there takes none here.
    if (this.status !== "waiting" || this.userCode) return;
    this.status = "checking";
    this.sinceCode = "";
    this.codeRefused = false;
    this.child?.stdin?.write(`${code}\n`);
    this.checking = setTimeout(
      () => this.abort(new AccountError("timeout", "Checking the code took too long.")),
      this.times.checkingMs,
    );
  }

  async cancel(): Promise<void> {
    this.abort(new AccountError("cancelled", "Signing in was cancelled."));
    await this.over;
  }

  private async perform(): Promise<void> {
    const lifetime = setTimeout(
      () => this.abort(new AccountError("timeout", "Signing in took too long.")),
      this.times.lifetimeMs,
    );
    let succeeded = false;
    try {
      const child = await this.run.spawn();
      this.child = child;
      const exit = await Promise.race([this.follow(child), this.aborted]);
      if (exit !== 0) throw new AccountError("refused", "Signing in didn't work.");
      this.status = "checking";
      this.accountId = await this.run.finish();
      succeeded = true;
    } catch (error) {
      this.error =
        error instanceof AccountError
          ? error.toWire()
          : { code: "failed", message: "Signing in didn't work." };
    }
    clearTimeout(lifetime);
    clearTimeout(this.checking);
    if (this.child) {
      await terminateWithTreeKill(this.child, { gracefulTimeoutMs: 1000, forceTimeoutMs: 2000 });
    }
    await this.run.cleanUp(succeeded).catch(() => undefined);
    this.output = "";
    this.sinceCode = "";
    this.status = succeeded ? "done" : "failed";
    this.run.onEnd?.();
  }

  private follow(child: ChildProcess): Promise<number | null> {
    // It may end while it is being typed to.
    child.stdin?.on("error", () => undefined);
    for (const stream of [child.stdout, child.stderr]) {
      stream?.setEncoding("utf8");
      stream?.on("data", (text: string) => this.read(text));
    }
    return new Promise((resolve, reject) => {
      child.once("error", () =>
        reject(new AccountError("not_started", "The agent's sign-in command couldn't be started.")),
      );
      child.once("close", (code) => resolve(code));
    });
  }

  private read(text: string): void {
    if (this.status === "starting") {
      this.output = (this.output + text).slice(-MAX_OUTPUT);
      const { link, userCode } = readSignInOutput(requireSignInAgent(this.run.agent), this.output);
      if (!link) return;
      this.link = link;
      this.userCode = userCode;
      this.output = "";
      this.status = "waiting";
      return;
    }
    if (this.status !== "checking") return;
    this.sinceCode = (this.sinceCode + text).slice(-MAX_OUTPUT);
    if (!wantsAnotherCode(this.sinceCode)) return;
    clearTimeout(this.checking);
    this.codeRefused = true;
    this.status = "waiting";
  }
}
