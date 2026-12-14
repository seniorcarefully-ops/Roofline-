import Anthropic from "@anthropic-ai/sdk";

/** Shared Claude client. Reads ANTHROPIC_API_KEY (set on Render; never logged). */
export const claude = new Anthropic();

// Meter every Claude call (estimated cost from the returned token usage).
const create = claude.messages.create.bind(claude.messages) as any;
(claude.messages as any).create = (body: any, opts?: any) => {
  if (body?.stream) return create(body, opts);
  const r = import("../costs/meter.js").then((x) => x.spendGuard("anthropic")).then(() => create(body, opts));
  if (!body?.stream && r && typeof r.then === "function")
    r.then((m: any) => import("../costs/meter.js").then((x) => x.meter("anthropic", x.anthropicCents(m?.usage), body?.model ?? "claude"))).catch(() => {});
  return r;
};

/** Model for customer-facing conversations (owner may change per route after measuring). */
export const CONVERSATION_MODEL = "claude-opus-5-5";
