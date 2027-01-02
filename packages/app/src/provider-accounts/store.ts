import type { ProviderAccount } from "@getpaseo/protocol/provider-accounts";
import { create } from "zustand";

/** What the account dialog is opened for. */
export type AccountDialogRequest = {
  serverId: string;
  /** Called with the account it was about. A sign-in then closes the dialog without a word. */
  onDone?: (accountId: string) => void;
  /** The layer of the sheet it opens over. */
  overlayParentLayer?: number;
} & (
  | { kind: "add"; agent?: string }
  | { kind: "rename"; account: ProviderAccount }
  | { kind: "key"; account: ProviderAccount }
  | { kind: "signIn"; account: ProviderAccount }
);

interface AccountDialogState {
  request: (AccountDialogRequest & { id: number }) | null;
}

export const useAccountDialogStore = create<AccountDialogState>(() => ({ request: null }));

let nextId = 1;

/** Opens the dialog over whatever is there, such as the model picker or a chat. */
export function openAccountDialog(request: AccountDialogRequest): void {
  useAccountDialogStore.setState({ request: { ...request, id: nextId++ } });
}

export function closeAccountDialog(): void {
  useAccountDialogStore.setState({ request: null });
}
