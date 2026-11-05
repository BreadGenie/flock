import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve, extname } from "node:path";
const port = Number(process.env.DEMO_PORT ?? 7881);
const gateway = `http://127.0.0.1:${process.env.SERVER_PORT ?? 7880}`;
// Only this trusted, local demo backend reads alpha's credential. Never serve this file or credentials.
const { secret } = JSON.parse(
  readFileSync(
    process.env.JETBRIDGE_CREDENTIALS ?? "../../.dev/data/backend-alpha.json",
    "utf8",
  ),
);
createServer(async (req, res) => {
  try {
    if (req.method === "POST" && req.url === "/join-token") {
      if (
        req.headers.origin &&
        req.headers.origin !== `http://127.0.0.1:${port}` &&
        req.headers.origin !== `http://localhost:${port}`
      ) {
        res.writeHead(403);
        res.end();
        return;
      }
      let raw = "";
      for await (const c of req) {
        raw += c;
        if (raw.length > 4096) throw new Error("Body too large");
      }
      const { room, subject } = JSON.parse(raw);
      const result = await fetch(`${gateway}/v1/grants`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${secret}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ room, subject }),
      });
      res.writeHead(result.status, { "content-type": "application/json" });
      res.end(await result.text());
      return;
    }
    if (req.url === "/config") {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          signaling: `ws://127.0.0.1:${process.env.SERVER_PORT ?? 7880}/signal`,
        }),
      );
      return;
    }
    const path = new URL(req.url, "http://localhost").pathname;
    if (
      req.method !== "GET" ||
      !(path === "/" || /^\/assets\/[a-zA-Z0-9_.-]+$/.test(path))
    ) {
      res.writeHead(404);
      res.end();
      return;
    }
    const file = resolve("dist", path === "/" ? "index.html" : path.slice(1));
    res.setHeader(
      "content-type",
      { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[
        extname(file)
      ] ?? "application/octet-stream",
    );
    res.end(readFileSync(file));
  } catch {
    res.writeHead(400);
    res.end(
      JSON.stringify({
        code: "invalid_request",
        message: "Demo request failed",
      }),
    );
  }
}).listen(port, "127.0.0.1", () =>
  console.log(`Demo http://127.0.0.1:${port}`),
);
