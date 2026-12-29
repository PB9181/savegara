import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-ignore node:sqlite is available in Node 22.5+/24
import { DatabaseSync } from "node:sqlite";
import app from "../src/server/app";
import { detectSpeechLang, pickTranscript, recognitionLangFor } from "../src/customer/voice";

function makeD1() {
  const db = new DatabaseSync(":memory:");
  const root = join(process.cwd(), "database");
  db.exec(readFileSync(join(root, "schema.sql"), "utf8"));
  db.exec(readFileSync(join(root, "seed-demo.sql"), "utf8"));
  const prepare = (sql: string) => {
    let params: unknown[] = [];
    const stmt = {
      bind(...p: unknown[]) { params = p; return stmt; },
      async first() { return db.prepare(sql).get(...(params as any[])) ?? null; },
      async all() { return { results: db.prepare(sql).all(...(params as any[])) }; },
      async run() { const r = db.prepare(sql).run(...(params as any[]));
        return { meta: { changes: Number(r.changes) } }; },
    };
    return stmt;
  };
  return { prepare, batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())),
    raw: db } as unknown as D1Database & { raw: any };
}
async function req(db: D1Database, path: string,
  opts: { method?: string; body?: unknown; token?: string } = {}) {
  const res = await app.request(path, {
    method: opts.method ?? "GET",
    headers: { "content-type": "application/json",
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  }, { DB: db, APP_ENV: "test" });
  return { status: res.status, json: await res.json() as any };
}
const src = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const chat = (db: D1Database, message: string, token?: string) =>
  req(db, "/api/v1/chat", { method: "POST", token, body: { message } });

describe("mobile voice Nepali+English, unsolved contact, chat scroll", () => {
  it("voice helpers: auto recogniser, spoken language, best alternative", () => {
    expect(recognitionLangFor("auto")).toBe("ne-NP");
    expect(recognitionLangFor("ne-NP")).toBe("ne-NP");
    expect(recognitionLangFor("en-NP")).toBe("en-NP");
    expect(detectSpeechLang("सस्तो डिल छ")).toBe("ne-NP");
    expect(detectSpeechLang("Sabai bhanda sasto deal ahile chha")).toBe("ne-NP");
    expect(detectSpeechLang("Here are the cheapest live deals today")).toBe("en-NP");
    expect(pickTranscript(["some noise", "sasto spa deal chha"])).toBe("sasto spa deal chha");
    expect(pickTranscript(["", "  "])).toBe("");
  });

  it("chat understands Devanagari, mixed and English questions", async () => {
    const db = makeD1();
    const nepali = await chat(db, "सबैभन्दा सस्तो डिल छ?");
    expect(nepali.status).toBe(200);
    expect(nepali.json.reply).toContain("sasto");
    expect(nepali.json.needsHuman).toBe(false);

    const mixed = await chat(db, "spa deal छ?");
    expect(mixed.status).toBe(200);
    expect(mixed.json.needsHuman).toBe(false);

    const how = await chat(db, "कसरी claim गर्ने?");
    expect(how.json.reply).toContain("Kasari claim garne");

    const english = await chat(db, "cheapest deals");
    expect(english.json.reply).toContain("sasto");
  });

  it("no solved/human prompts; only unsolved genuine problems need a person", async () => {
    const db = makeD1();
    const talk = await chat(db, "talk to a person");
    expect(talk.json).toMatchObject({ resolved: false, needsHuman: false });
    expect(talk.json.reply).not.toContain("Still need a person");

    const problem = await chat(db, "Vendor refused my code and asked full price");
    expect(problem.json).toMatchObject({ resolved: false, needsHuman: true,
      suggestedAction: "contact_human" });
    expect(problem.json.reply).toContain("Email or call");

    const nepaliProblem = await chat(db, "विक्रेताले कोड अस्वीकार गर्यो");
    expect(nepaliProblem.json.needsHuman).toBe(true);

    const guarantee = await chat(db, "refund guarantee kasari kaam garcha?");
    expect(guarantee.json.reply).not.toContain("Did that solve it?");
    expect(guarantee.json.reply).not.toContain("Still need a person");

    const normal = await chat(db, "How do I claim?");
    expect(normal.json.needsHuman).toBe(false);
  });

  it("ticket only for registered customers; contact comes from account", async () => {
    const db = makeD1();
    const message = "Vendor refused my claim code ABC123 today and asked full price";
    const guest = await req(db, "/api/v1/chat/escalate", { method: "POST",
      body: { message, attemptedResolution: true, stillNeedsHuman: true,
        contactPhone: "9846666666", contactEmail: "guest@example.com" } });
    expect(guest.status).toBe(401);
    expect(guest.json).toMatchObject({ error: "registered_customers_only",
      ticketCreated: false });
    expect(db.raw.prepare("SELECT COUNT(*) n FROM support_tickets").get().n).toBe(0);

    const signup = await req(db, "/api/v1/auth/customer/signup", { method: "POST",
      body: { name: "Chat Tester", mobile: "9847777777",
        email: "chat@example.com", password: "password123", consent: true } });
    expect(signup.status).toBe(201);
    await req(db, "/api/v1/auth/email-verification/verify", { method: "POST",
      body: { token: signup.json.emailVerification.testToken } });
    const ticket = await req(db, "/api/v1/chat/escalate", { method: "POST",
      token: signup.json.token,
      body: { message, attemptedResolution: true, stillNeedsHuman: true,
        claimCode: "ABC123" } });
    expect(ticket.status).toBe(201);
    expect(ticket.json.ticketCreated).toBe(true);
    const row = db.raw.prepare(
      "SELECT user_id, contact_phone, contact_email FROM support_tickets").get();
    expect(row.user_id).toBe(signup.json.user.id);
    expect(row.contact_phone).toBe("9847777777");
    expect(row.contact_email).toBe("chat@example.com");
  });

  it("mobile chat scrolls back, continues after speaking, contact card wired", () => {
    const appTsx = src("src/customer/App.tsx");
    const css = src("src/customer/app.css");
    expect(appTsx).not.toContain("Did that solve it?");
    expect(appTsx).not.toContain("Still need a person");
    expect(appTsx).toContain("Auto · नेपाली + English");
    expect(appTsx).toContain("Nepali or English — बोल्नुहोस् / speak now");
    expect(appTsx).toContain("language-not-supported");
    expect(appTsx).toContain("pickTranscript(alternatives)");
    expect(appTsx).toContain("mailto:${company.supportEmail}");
    expect(appTsx).toContain("tel:${company.supportPhone || company.whatsapp}");
    expect(appTsx).toContain("Sign in to open a ticket");
    expect(appTsx).toContain("Tickets are for registered customers");
    expect(appTsx).toContain("logRef");
    expect(appTsx).toContain("nearBottomRef");
    expect(appTsx).toContain("↓ Latest");
    expect(css).toContain("max-height: calc(100dvh - 96px");
    expect(css).toContain("-webkit-overflow-scrolling: touch");
    expect(css).toContain("overscroll-behavior: contain");
    expect(css).toContain(".sg-chat-log { flex: 1 1 auto; min-height: 96px;");
  });
});
