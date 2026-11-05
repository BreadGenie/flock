import { Call } from "@jetbridge/sdk-core";
const params = new URLSearchParams(location.search);
const call = new Call({ iceTransportPolicy: params.get("ice") === "relay" ? "relay" : "all", turnTransport: (params.get("turn") ?? undefined) as "udp" | "tcp" | "tls" | undefined });
const $ = (id: string) => document.getElementById(id)!;
const status = (s: string) => {
  $("status").textContent = s;
};
($("subject") as HTMLInputElement).value = crypto.randomUUID();
const error = (e: Error & { code?: string }) =>
  status(`${e.name}: ${e.code ?? ""} ${e.message}`);
call.onError = error;
call.onStateChange = (state) => {
  status(state);
  if (state === "closed") {
    $("remote").replaceChildren();
    ($("local") as HTMLVideoElement).srcObject = null;
  }
};
call.onTrack = (track, id) => {
  const el = document.createElement(track.kind === "video" ? "video" : "audio");
  el.id = id;
  el.autoplay = true;
  if (el instanceof HTMLVideoElement) el.playsInline = true;
  el.srcObject = new MediaStream([track]);
  $("remote").append(el);
  void el.play().catch(() => status("Click the page to enable remote audio"));
};
call.onTrackClosed = (id) => document.getElementById(id)?.remove();
const action = (id: string, fn: () => Promise<unknown>) => {
  $(id).onclick = () => {
    void fn().catch(error);
  };
};
action("join", async () => {
  const room = ($("room") as HTMLInputElement).value,
    subject = ($("subject") as HTMLInputElement).value;
  const res = await fetch("/join-token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ room, subject }),
  });
  const grant = await res.json();
  if (!res.ok) throw new Error(grant.message);
  const config = await (await fetch("/config")).json();
  await call.connect(new URL(config.signaling, location.href.replace(/^http/, "ws")).href);
  await call.join({ token: grant.token, project: grant.project, room });
});
action("camera", async () => {
  const track = await call.publishCamera();
  ($("local") as HTMLVideoElement).srcObject = new MediaStream([track]);
});
action("mic", () => call.publishMic());
action("screen", () => call.publishScreen());
action("stopScreen", () => call.unpublish("screen"));
action("leave", async () => {
  await call.leave();
  $("remote").replaceChildren();
  ($("local") as HTMLVideoElement).srcObject = null;
});
window.addEventListener("pagehide", () => void call.leave());
// Expose the same SDK instance for the local synthetic-media acceptance test.
Object.assign(window, { jetbridge: call });
