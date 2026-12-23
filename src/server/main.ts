import { createPool } from "../db.js";
import { migrate } from "../migrate.js";
import { createApp } from "./app.js";

const pool = createPool();
await migrate(pool);
const port = Number(process.env.PORT ?? 3000);
createApp(pool).listen(port, () => console.log(`Roofline server on :${port}`));
// Customers' domains: check pending DNS every 10 minutes so sites go live soon after they add the records.
setInterval(() => { import("../owner/alerts.js").then((A) => A.checkHotLeads(pool)).catch((e) => console.error("hot lead check failed:", e.message)); }, 15 * 60_000).unref();
setInterval(() => { import("../domains/domains.js").then((D) => D.checkPendingDomains(pool)).catch((e) => console.error("domain check failed:", e.message)); }, 10 * 60_000).unref();
// Readypin runs on its own while Roofline's daily job is stopped: hourly verification check + day 1/3/7 reminders
// (each reminder is sent once; the counter makes hourly runs safe). Google calls count against Readypin's allowance.
setInterval(() => {
  import("../costs/meter.js").then((M) => M.asReadypin(async () => {
    const S = await import("../readypin/start.js");
    await S.checkAllVerifications(pool);
    await S.verificationReminders(pool, (await import("../build/pipeline.js")).APP_BASE_URL);
    await (await import("../readypin/intake.js")).rescoreCustomers(pool);
    await (await import("../readypin/support.js")).supportReminders(pool);
    const RL = await import("../readypin/leads.js");
    if (new Date().getUTCHours() === 14) await RL.importLeads(pool, 7);
    await RL.checkGoogle(pool, 200);
    if (new Date().getUTCHours() === 15) await (await import("../readypin/coldemail.js")).queueRpLeads(pool, 60);
  })).catch((e) => console.error("readypin hourly failed:", e instanceof Error ? e.message : e));
}, 60 * 60_000).unref();
