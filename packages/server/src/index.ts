import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import * as mediasoup from "mediasoup";
import { openStore } from "./store.js";
import {
  AuthError,
  assertName,
  mint,
  verify,
  scope,
  type Grant,
} from "./auth.js";
import { turnCredentials } from "./turn.js";
type Transport = mediasoup.types.WebRtcTransport;
type Peer = {
  ws: WebSocket;
  grant: Grant;
  transports: Map<string, { transport: Transport; direction: string }>;
  producers: Map<string, mediasoup.types.Producer>;
  consumers: Map<string, mediasoup.types.Consumer>;
  timer?: NodeJS.Timeout;
};
type Room = { router: mediasoup.types.Router; peers: Set<Peer> };
export async function start(
  options: { port?: number; rtcPort?: number; dataDir?: string } = {},
) {
  const store = openStore(
    options.dataDir ?? process.env.JETBRIDGE_DATA_DIR ?? ".dev/data",
  );
  const worker = await mediasoup.createWorker({
    rtcMinPort: Number(process.env.RTC_MIN_PORT ?? 50001),
    rtcMaxPort: Number(process.env.RTC_MAX_PORT ?? 50100),
    logLevel: "warn",
  });
  worker.on("died", () => process.exit(1));
  const rtc = await worker.createWebRtcServer({
    listenInfos: [
      {
        protocol: "udp",
        ip: process.env.RTC_LISTEN_IP ?? "127.0.0.1",
        announcedAddress: process.env.RTC_ANNOUNCED_IP ?? "127.0.0.1",
        port: options.rtcPort ?? Number(process.env.RTC_PORT ?? 50000),
      },
    ],
  });
  const rooms = new Map<string, Room>();
  const used = new Map<string, number>();
  const roomKey = (p: string, r: string) => JSON.stringify([p, r]);
  const send = (ws: WebSocket, message: unknown) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };
  function cleanup(peer: Peer, room: Room) {
    if (!room.peers.delete(peer)) return;
    clearTimeout(peer.timer);
    for (const p of peer.producers.values()) {
      for (const other of room.peers)
        send(other.ws, { event: "producerClosed", data: { id: p.id } });
    }
    for (const { transport } of peer.transports.values()) transport.close();
    if (!room.peers.size) {
      room.router.close();
      rooms.delete(roomKey(peer.grant.project, peer.grant.room));
    }
  }
  const server = createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    try {
      if (req.url === "/health") {
        res.end(JSON.stringify({ status: "ok", protocol: 1 }));
        return;
      }
      const project = store.authenticate(req.headers.authorization);
      const url = new URL(req.url!, "http://localhost");
      if (req.method === "POST" && url.pathname === "/v1/grants") {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 8192)
            throw new AuthError("invalid_request", "Body too large");
        }
        const b = JSON.parse(body);
        assertName(b.room);
        assertName(b.subject);
        if (b.project !== undefined && b.project !== project)
          throw new AuthError(
            "scope_mismatch",
            "Backend credential belongs to another project",
          );
        const token = mint(
          store.secrets.issuerKey,
          project,
          b.room,
          b.subject,
          b.ttl ?? 300,
        );
        store.db
          .prepare("INSERT OR IGNORE INTO rooms VALUES (?,?)")
          .run(project, b.room);
        res.end(JSON.stringify({ token, project, room: b.room, protocol: 1 }));
        return;
      }
      const match = url.pathname.match(
        /^\/v1\/projects\/([^/]+)\/rooms\/([^/]+)$/,
      );
      if (req.method === "GET" && match) {
        scope({ project, room: match[2] }, match[1], match[2]);
        const row = store.db
          .prepare("SELECT project,id FROM rooms WHERE project=? AND id=?")
          .get(project, match[2]);
        if (!row) {
          res.statusCode = 404;
          res.end(JSON.stringify({ code: "not_found" }));
          return;
        }
        res.end(
          JSON.stringify({
            ...row,
            participants:
              rooms.get(roomKey(project, match[2]))?.peers.size ?? 0,
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ code: "not_found" }));
    } catch (e) {
      res.statusCode = e instanceof AuthError ? 403 : 400;
      res.end(
        JSON.stringify({
          code: e instanceof AuthError ? e.code : "invalid_request",
          message: (e as Error).message,
        }),
      );
    }
  });
  const wss = new WebSocketServer({
    server,
    path: "/signal",
    maxPayload: 65536,
  });
  // Serialize room creation and join admission across sockets, not only per socket.
  let admission = Promise.resolve();
  wss.on("connection", (ws) => {
    let peer: Peer | undefined, room: Room | undefined;
    const authDeadline = setTimeout(
      () => ws.close(4001, "join timeout"),
      10000,
    );
    let queue = Promise.resolve();
    ws.on("message", (raw) => {
      queue = queue
        .then(async () => {
          let id: unknown;
          try {
            const m = JSON.parse(raw.toString());
            id = m.id;
            const b = m.data ?? {};
            let result: unknown = {};
            if (m.method === "join") {
              if (peer) throw new AuthError("invalid_state", "Already joined");
              const g = verify(store.secrets.issuerKey, b.token);
              scope(g, b.project, b.room);
              if (b.protocol !== 1)
                throw new AuthError(
                  "unsupported_protocol",
                  "Only protocol 1 is supported",
                );
              const join = admission.then(async () => {
                for (const [jti, exp] of used)
                  if (exp <= Date.now() / 1000) used.delete(jti);
                if (used.has(g.jti))
                  throw new AuthError(
                    "grant_replayed",
                    "Join grant already consumed",
                  );
                const key = roomKey(g.project, g.room);
                room = rooms.get(key);
                if (!room) {
                  const router = await worker.createRouter({
                    mediaCodecs: [
                      {
                        kind: "audio",
                        mimeType: "audio/opus",
                        clockRate: 48000,
                        channels: 2,
                      },
                      {
                        kind: "video",
                        mimeType: "video/VP8",
                        clockRate: 90000,
                        parameters: { "x-google-start-bitrate": 1000 },
                      },
                    ],
                  });
                  room = { router, peers: new Set() };
                  rooms.set(key, room);
                }
                if (room.peers.size >= 2)
                  throw new AuthError(
                    "room_full",
                    "This slice supports two participants",
                  );
                if ([...room.peers].some((p) => p.grant.subject === g.subject))
                  throw new AuthError(
                    "identity_in_use",
                    "Subject already joined",
                  );
                if (ws.readyState !== WebSocket.OPEN) {
                  if (!room.peers.size) {
                    room.router.close();
                    rooms.delete(key);
                  }
                  throw new Error("Socket closed");
                }
                used.set(g.jti, g.exp);
                peer = {
                  ws,
                  grant: g,
                  transports: new Map(),
                  producers: new Map(),
                  consumers: new Map(),
                };
                room.peers.add(peer);
                clearTimeout(authDeadline);
                peer.timer = setTimeout(
                  () => {
                    cleanup(peer!, room!);
                    ws.close(4003, "grant_expired");
                  },
                  Math.max(1, g.exp * 1000 - Date.now()),
                );
                result = {
                  iceServers: turnCredentials(g),
                  rtpCapabilities: room.router.rtpCapabilities,
                  producers: [...room.peers].flatMap((p) =>
                    p === peer
                      ? []
                      : [...p.producers.values()].map((p) => ({
                          id: p.id,
                          kind: p.kind,
                        })),
                  ),
                  protocol: 1,
                };
              });
              admission = join.catch(() => {});
              await join;
            } else {
              if (!peer || !room || !room.peers.has(peer))
                throw new AuthError("not_joined", "Join first");
              if (peer.grant.exp <= Date.now() / 1000)
                throw new AuthError("grant_expired", "Grant expired");
              // All resources resolve through the authenticated connection; client scope never selects a room.
              if (b.project !== undefined || b.room !== undefined)
                scope(
                  peer.grant,
                  b.project ?? peer.grant.project,
                  b.room ?? peer.grant.room,
                );
              const ownTransport = () => {
                const t = peer!.transports.get(b.transportId);
                if (!t)
                  throw new AuthError(
                    "scope_mismatch",
                    "Transport not owned by connection",
                  );
                return t;
              };
              switch (m.method) {
                case "createTransport": {
                  if (
                    !["send", "recv"].includes(b.direction) ||
                    [...peer.transports.values()].some(
                      (t) => t.direction === b.direction,
                    )
                  )
                    throw new Error("Invalid or duplicate transport");
                  const t = await room.router.createWebRtcTransport({
                    webRtcServer: rtc,
                    enableUdp: true,
                    enableTcp: false,
                  });
                  peer.transports.set(t.id, {
                    transport: t,
                    direction: b.direction,
                  });
                  result = {
                    id: t.id,
                    iceParameters: t.iceParameters,
                    iceCandidates: t.iceCandidates,
                    dtlsParameters: t.dtlsParameters,
                  };
                  break;
                }
                case "connectTransport":
                  await ownTransport().transport.connect({
                    dtlsParameters: b.dtlsParameters,
                  });
                  break;
                case "produce": {
                  const t = ownTransport();
                  if (t.direction !== "send" || peer.producers.size >= 3)
                    throw new Error("Publication limit or wrong transport");
                  const p = await t.transport.produce({
                    kind: b.kind,
                    rtpParameters: b.rtpParameters,
                  });
                  peer.producers.set(p.id, p);
                  for (const other of room.peers)
                    if (other !== peer)
                      send(other.ws, {
                        event: "producer",
                        data: { id: p.id, kind: p.kind },
                      });
                  result = { id: p.id };
                  break;
                }
                case "consume": {
                  const t = ownTransport();
                  const source = [...room.peers].find(
                    (p) => p !== peer && p.producers.has(b.producerId),
                  );
                  if (
                    t.direction !== "recv" ||
                    !source ||
                    !room.router.canConsume({
                      producerId: b.producerId,
                      rtpCapabilities: b.rtpCapabilities,
                    })
                  )
                    throw new AuthError(
                      "scope_mismatch",
                      "Producer unavailable in this room",
                    );
                  if (
                    [...peer.consumers.values()].some(
                      (c) => c.producerId === b.producerId,
                    )
                  )
                    throw new Error("Already subscribed");
                  const c = await t.transport.consume({
                    producerId: b.producerId,
                    rtpCapabilities: b.rtpCapabilities,
                    paused: true,
                  });
                  peer.consumers.set(c.id, c);
                  c.on("producerclose", () => {
                    peer!.consumers.delete(c.id);
                    send(ws, {
                      event: "producerClosed",
                      data: { id: b.producerId },
                    });
                  });
                  result = {
                    id: c.id,
                    producerId: c.producerId,
                    kind: c.kind,
                    rtpParameters: c.rtpParameters,
                  };
                  break;
                }
                case "resume": {
                  const c = peer.consumers.get(b.consumerId);
                  if (!c)
                    throw new AuthError("scope_mismatch", "Unknown consumer");
                  await c.resume();
                  break;
                }
                case "closeProducer": {
                  const p = peer.producers.get(b.producerId);
                  if (!p)
                    throw new AuthError("scope_mismatch", "Unknown producer");
                  p.close();
                  peer.producers.delete(p.id);
                  for (const other of room.peers)
                    if (other !== peer)
                      send(other.ws, {
                        event: "producerClosed",
                        data: { id: p.id },
                      });
                  break;
                }
                case "leave":
                  cleanup(peer, room);
                  break;
                default:
                  throw new Error("Unknown method");
              }
            }
            send(ws, { id, result });
          } catch (e) {
            send(ws, {
              id,
              error: {
                code: e instanceof AuthError ? e.code : "invalid_request",
                message: (e as Error).message,
              },
            });
          }
        })
        .catch(() => ws.close(1011));
    });
    ws.on("close", () => {
      clearTimeout(authDeadline);
      void queue.finally(() => {
        if (peer && room) cleanup(peer, room);
      });
    });
    ws.on("error", () => {});
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(
      options.port ?? Number(process.env.SERVER_PORT ?? 7880),
      "127.0.0.1",
      resolve,
    );
  });
  console.log(
    `Jetbridge signaling ready on ${JSON.stringify(server.address())}; UDP ${options.rtcPort ?? process.env.RTC_PORT ?? 50000}`,
  );
  return {
    server,
    store,
    async close() {
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      for (const room of rooms.values())
        for (const p of room.peers) clearTimeout(p.timer);
      worker.close();
      await new Promise<void>((r) => server.close(() => r()));
      store.db.close();
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const app = await start();
  for (const sig of ["SIGINT", "SIGTERM"] as const)
    process.on(sig, () => void app.close().then(() => process.exit(0)));
}
