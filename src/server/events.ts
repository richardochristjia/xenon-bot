import { EventEmitter } from "node:events";
import { WebSocketServer, type WebSocket } from "ws";

export interface XenonEvent { type: string; [k: string]: unknown }

export class EventBus {
  private em = new EventEmitter();
  private lastPreview = new Map<string, number>();
  clients = new Set<WebSocket>();

  on(fn: (e: XenonEvent) => void) { this.em.on("e", fn); return () => this.em.off("e", fn); }

  emit(e: XenonEvent) {
    // session.preview is throttled to 4/s per session
    if (e.type === "session.preview") {
      const now = Date.now(), id = String(e.id);
      if (now - (this.lastPreview.get(id) ?? 0) < 250) return;
      this.lastPreview.set(id, now);
    }
    this.em.emit("e", e);
    const msg = JSON.stringify(e);
    for (const c of this.clients) if (c.readyState === c.OPEN) c.send(msg);
  }

  /** Attach `/ws/events` fan-out; the caller has already authenticated the upgrade. */
  attach(wss: WebSocketServer, req: import("node:http").IncomingMessage, socket: import("node:stream").Duplex, head: Buffer) {
    wss.handleUpgrade(req, socket, head, (ws) => {
      this.clients.add(ws);
      ws.on("close", () => this.clients.delete(ws));
    });
  }
}
