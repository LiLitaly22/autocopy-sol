export default {
  async fetch(request, env) {
    const origin = "https://lilitaly22.github.io";
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Content-Type": "application/json"
    };

    if (request.method === "OPTIONS") return new Response(null, { headers });
    if (request.method !== "POST") return new Response("POST only", { status: 405, headers });
    if (request.headers.get("Origin") !== origin) return new Response("Not allowed", { status: 403, headers });

    try {
      const body = await request.json();
      if (
        body.method !== "getTokenAccountsByOwner" ||
        !Array.isArray(body.params) ||
        body.params.length !== 3 ||
        typeof body.params[0] !== "string"
      ) {
        return new Response(JSON.stringify({ error: { message: "Invalid request" } }), { status: 400, headers });
      }

      const providers = ["https://solana-rpc.publicnode.com", env.ONFINALITY_URL].filter(Boolean);
      let lastError = "No RPC provider available";

      for (const url of providers) {
        try {
          const upstream = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body)
          });
          const raw = await upstream.text();
          if (!upstream.ok) {
            lastError = "RPC HTTP " + upstream.status;
            continue;
          }
          const data = JSON.parse(raw);
          if (data.error) {
            lastError = data.error.message || "RPC error";
            continue;
          }
          if (!data.result || !Array.isArray(data.result.value)) {
            lastError = "Invalid RPC response";
            continue;
          }
          return new Response(raw, { status: 200, headers });
        } catch (error) {
          lastError = error.message;
        }
      }

      return new Response(JSON.stringify({ error: { message: lastError } }), { status: 502, headers });
    } catch (error) {
      return new Response(JSON.stringify({ error: { message: error.message } }), { status: 500, headers });
    }
  }
};
