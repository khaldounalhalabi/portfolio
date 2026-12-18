import "dotenv/config";
import { createServer } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { Pool } from "pg";
import { config } from "./config.js";
import { createApp } from "./app.js";
import { oauth } from "./auth/oauth.js";
import { mcpConfig } from "./mcp/config.js";
import { Requests } from "./mcp/requests.js";
import { mcpRoutes } from "./mcp/server.js";

const app = createApp();
const settings = mcpConfig();
let pool: Pool | undefined;
let auth: ReturnType<typeof oauth> | undefined;
if (settings) {
  pool = new Pool({
    connectionString: settings.MCP_DATABASE_URL,
    max: 5,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
    options: "-c timezone=UTC",
  });
  pool.on("error", () => console.error("MCP database connection failed"));
  const owner = await pool.query(
    "select 1 from portfolio_private.owner where user_id=$1",
    [settings.PORTFOLIO_OWNER_ID],
  );
  if (!owner.rowCount)
    throw new Error("Portfolio owner configuration mismatch");
  auth = oauth(pool, settings);
  const requests = new Requests(pool, settings);
  app.route("/", mcpRoutes(requests, auth));
  await requests.cleanup();
  setInterval(
    () => requests.cleanup().catch(() => console.error("MCP cleanup failed")),
    600000,
  ).unref();
}
const listener = getRequestListener(app.fetch);
const counters = new Map<string, number>();
setInterval(() => counters.clear(), 60000).unref();
const server = createServer((req, res) => {
  const path = req.url?.split("?")[0] ?? "";
  if (auth && !path.startsWith("/api/") && path !== "/health") {
    const group =
      path === "/reg"
        ? "registration"
        : path.startsWith("/review/") || path.startsWith("/connect/")
          ? "owner"
          : "mcp";
    const key = group + req.socket.remoteAddress;
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    if (n > (group === "registration" ? 10 : group === "owner" ? 60 : 180)) {
      res.writeHead(429, { "Retry-After": "60" }).end();
      return;
    }
    if (auth.route(req, res)) return;
  }
  void listener(req, res);
});
server.listen(config.port, () =>
  console.log("Portfolio services listening on port", config.port),
);
function shutdown() {
  server.close(() => {
    void pool?.end();
  });
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
