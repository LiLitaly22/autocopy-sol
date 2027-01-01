import test from "node:test";
import assert from "node:assert/strict";
import worker from "./src/index.js";

test("health route identifies the worker as paper-only", async () => {
  const response = await worker.fetch(new Request("https://worker.test/health"), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.paper_only, true);
  assert.equal(body.live_trading_enabled, false);
  assert.deepEqual(body.pairs, ["SOL-USD", "ETH-USD", "XRP-USD"]);
});

test("unknown routes return 404", async () => {
  const response = await worker.fetch(new Request("https://worker.test/not-a-route"), {});
  assert.equal(response.status, 404);
});

test("status route reports paper balance and limits", async () => {
  const db = {
    prepare(sql) {
      return {
        first: async () => {
          if (sql.includes("SELECT cash,updated_at")) return { cash: 1000, updated_at: "test" };
          if (sql.includes("COUNT(*) AS trade_count")) return { trade_count: 0, realized_net_pnl: 0 };
          throw new Error("Unexpected first query: " + sql);
        },
        all: async () => {
          if (sql.includes("FROM positions")) return { results: ["SOL-USD", "ETH-USD", "XRP-USD"].map(product => ({ product, qty: 0, entry: 0, cost: 0 })) };
          if (sql.includes("FROM trades")) return { results: [] };
          throw new Error("Unexpected all query: " + sql);
        }
      };
    }
  };
  const response = await worker.fetch(new Request("https://worker.test/status"), { DB: db });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.cash, 1000);
  assert.equal(body.starting_cash, 1000);
  assert.equal(body.trade_size_usd, 3);
  assert.equal(body.max_open_exposure_usd, 100);
  assert.equal(body.live_trading_enabled, false);
  assert.equal(body.trade_count, 0);
});

test("scheduled scan requests market data for all configured pairs without live orders", async () => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async url => {
    urls.push(String(url));
    if (String(url).includes("/candles?")) return Response.json([]);
    return Response.json({ bid: "100", ask: "101", price: "100.5" });
  };
  try {
    await worker.scheduled({}, {}, { waitUntil() {} });
    assert.equal(urls.length, 6);
    for (const pair of ["SOL-USD", "ETH-USD", "XRP-USD"]) {
      assert.equal(urls.some(url => url.includes("/products/" + pair + "/candles?")), true);
      assert.equal(urls.some(url => url.includes("/products/" + pair + "/ticker")), true);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
