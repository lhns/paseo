import type { Page } from "@playwright/test";
import { daemonWsRoutePattern } from "./daemon-port";
import { parseWsJsonFrame } from "./ws-frames";

/**
 * The test daemon has speech turned off, and the composer offers no voice buttons there. This has
 * the host say that it has dictation and voice mode. Call it before the page loads.
 */
export async function reportHostVoice(page: Page): Promise<void> {
  await page.routeWebSocket(daemonWsRoutePattern(), (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => server.send(message));
    server.onMessage((message) => socket.send(withVoice(message)));
  });
}

function withVoice(message: string | Buffer): string | Buffer {
  const envelope = parseWsJsonFrame<{
    message?: { type?: string; payload?: Record<string, unknown> };
  }>(message);
  const payload = envelope?.message?.payload;
  if (envelope?.message?.type !== "status" || payload?.status !== "server_info") return message;
  const enabled = { enabled: true, reason: "" };
  payload.capabilities = { voice: { dictation: enabled, voice: enabled } };
  return JSON.stringify(envelope);
}
