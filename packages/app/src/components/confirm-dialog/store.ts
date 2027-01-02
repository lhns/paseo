import { create } from "zustand";
import type { ConfirmDialogInput } from "@/utils/confirm-dialog";

export interface ConfirmRequest extends ConfirmDialogInput {
  id: number;
  resolve: (confirmed: boolean) => void;
}

interface ConfirmState {
  /** Whether a host is mounted to draw the dialogs. */
  active: boolean;
  queue: ConfirmRequest[];
}

export const useConfirmStore = create<ConfirmState>(() => ({ active: false, queue: [] }));

let nextId = 1;

/** Null where no host draws the dialog: the platform's own box is then what there is. */
export function confirmInApp(input: ConfirmDialogInput): Promise<boolean> | null {
  if (!useConfirmStore.getState().active) return null;
  return new Promise<boolean>((resolve) => {
    const request = { ...input, id: nextId++, resolve };
    useConfirmStore.setState(({ queue }) => ({ queue: [...queue, request] }));
  });
}

export function settleConfirm(request: ConfirmRequest, confirmed: boolean): void {
  useConfirmStore.setState(({ queue }) => ({
    queue: queue.filter((entry) => entry.id !== request.id),
  }));
  request.resolve(confirmed);
}
