// alma-managed-extension: Alma keeps this file up to date. Copy it under another name to keep your changes.
//
// Alma shows a herdr pane's pi conversation as a chat, read from pi's
// session file. pi writes a reply there only once it is done; this hands
// Alma the reply while pi writes it, so the chat follows along.
// @ts-nocheck

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DIR = path.join(os.homedir(), ".cache", "alma", "pi-live");
const EVERY_MS = 120;

export default function (pi) {
  // A herdr pane: HERDR_ENV in herdr's command line, HC_TERMINAL_ID in
  // herdr-core (Herdr.app), which sets no HERDR_ENV.
  if (process.env.HERDR_ENV !== "1" && !process.env.HC_TERMINAL_ID) return;
  let tui = false;
  let file = "";
  let pending = null;
  let timer;
  let last = 0;

  const fileOf = (ctx) => {
    const id = ctx?.sessionManager?.getSessionId?.();
    return typeof id === "string" && /^[A-Za-z0-9._-]+$/.test(id) ? path.join(DIR, id + ".json") : "";
  };
  const write = () => {
    timer = undefined;
    const message = pending;
    pending = null;
    if (!message || !file) return;
    last = Date.now();
    try {
      fs.mkdirSync(DIR, { recursive: true });
      const tmp = file + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, at: last, message }));
      fs.renameSync(tmp, file);
    } catch {}
  };
  const clear = () => {
    pending = null;
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (file) {
      try {
        fs.unlinkSync(file);
      } catch {}
    }
  };

  pi.on("session_start", (_event, ctx) => {
    // The pane's own pi only: print, JSON and RPC runs have no chat.
    tui = ctx?.mode === "tui";
    clear();
    file = tui ? fileOf(ctx) : "";
  });
  pi.on("message_update", (event, ctx) => {
    if (!tui || event?.message?.role !== "assistant") return;
    const now = fileOf(ctx);
    if (now !== file) {
      clear();
      file = now;
    }
    pending = event.message;
    if (!timer) timer = setTimeout(write, Math.max(0, EVERY_MS - (Date.now() - last)));
  });
  pi.on("message_end", () => clear());
  pi.on("session_shutdown", () => clear());
}
