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
