import { createElement as h, useState, type ReactNode } from "react";
import { useMeeting, usePlaybackTrack, type Participant } from "@jetbridge/react";
export interface Strings {
  controls: string;
  mic: string;
  camera: string;
  screen: string;
  leave: string;
  devices: string;
  refresh: string;
  local: string;
  participants: string;
  notice: (code: string, message: string) => string;
}
export const defaultStrings: Strings = {
  controls: "Meeting controls",
  mic: "Microphone",
  camera: "Camera",
  screen: "Screen share",
  leave: "Leave",
  devices: "Device chooser",
  refresh: "Refresh devices",
  local: "You",
  participants: "Participants",
  notice: (code, message) =>
    ({
      removed: "You were removed from the room.",
      banned: "You are banned from the room.",
      room_ended: "The room has ended.",
      authority_expired: "Your authorization has expired.",
      attachment_replaced: "Meeting moved to another device.",
    })[code] ?? message,
};
type Labels = { strings?: Partial<Strings> };
const labels = (s?: Partial<Strings>) => ({ ...defaultStrings, ...s });
export function Track({
  track,
  local = false,
}: {
  track?: MediaStreamTrack;
  local?: boolean;
}) {
  const {ref,blocked,retry} = usePlaybackTrack(track);
  return track
    ? h("span", null, h("video", {
        ref,
        autoPlay: true,
        playsInline: true,
        muted: local,
        "aria-label": track.kind === "audio" ? "Audio" : "Video",
        hidden: track.kind === "audio",
      }), blocked ? h("button", {type:"button",onClick:retry}, "Enable playback") : null)
    : null;
}
export function ParticipantTile({
  participant,
  strings,
}: {
  participant: Participant;
  strings?: Partial<Strings>;
}) {
  const { snapshot } = useMeeting();
  return h(
    "article",
    { className: "jb-tile", "aria-label": participant.subject },
    h("p", null, participant.subject),
    ...snapshot.remoteTracks
      .filter((t) => t.connection === participant.connection)
      .map((t) => h(Track, { key: t.id, track: t.track })),
  );
}
export function Notice({ strings }: Labels) {
  const { snapshot } = useMeeting();
  const s = labels(strings);
  return snapshot.error
    ? h(
        "p",
        { role: "alert", "data-code": snapshot.error.code ?? "unknown_error" },
        s.notice(
          snapshot.error.code ?? "unknown_error",
          snapshot.error.message,
        ),
      )
    : null;
}
export function Toolbar({ strings }: Labels) {
  const { session, snapshot } = useMeeting();
  const s = labels(strings);
  const [busy, setBusy] = useState(false);
  const run = (fn: () => Promise<unknown>) => {
    setBusy(true);
    void fn()
      .catch(session.reportError)
      .finally(() => setBusy(false));
  };
  return h(
    "div",
    { role: "toolbar", "aria-label": s.controls },
    ...(["mic", "camera", "screen"] as const).map((source) =>
      h(
        "button",
        {
          key: source,
          type: "button",
          disabled: busy || snapshot.state !== "joined",
          "aria-pressed": !!snapshot.localTracks[source],
          onClick: () =>
            run(() => session.setSource(source, !snapshot.localTracks[source])),
        },
        s[source],
      ),
    ),
    h(
      "button",
      {
        type: "button",
        disabled:
          busy || snapshot.state === "idle" || (snapshot.state === "closed" && snapshot.recovery !== "recovering"),
        onClick: () => run(session.leave),
      },
      s.leave,
    ),
  );
}
export function DeviceChooser({ strings }: Labels) {
  const { session, snapshot } = useMeeting();
  const s = labels(strings);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      session.reportError(e);
    } finally {
      setBusy(false);
    }
  };
  return h(
    "fieldset",
    { disabled: busy || snapshot.state !== "joined" },
    h("legend", null, s.devices),
    h(
      "button",
      {
        type: "button",
        onClick: () =>
          void run(async () => setDevices(await session.devices())),
      },
      s.refresh,
    ),
    ...(["mic", "camera"] as const).map((source) =>
      h(
        "label",
        { key: source },
        s[source],
        h(
          "select",
          {
            "aria-label": s[source] + " device",
            value: snapshot.localTracks[source]?.getSettings().deviceId ?? "",
            onChange: (e) =>
              void run(() =>
                session.selectDevice(
                  source,
                  (e.currentTarget as HTMLSelectElement).value,
                ),
              ),
          },
          h("option", { value: "", disabled: true }, s.devices),
          ...devices
            .filter(
              (d) =>
                d.kind === (source === "mic" ? "audioinput" : "videoinput"),
            )
            .map((d, i) =>
              h(
                "option",
                { key: d.deviceId, value: d.deviceId },
                d.label || s[source] + " " + (i + 1),
              ),
            ),
        ),
      ),
    ),
  );
}
export function Meeting({
  strings,
  layout,
}: {
  strings?: Partial<Strings>;
  layout?: (tiles: ReactNode) => ReactNode;
}) {
  const { snapshot } = useMeeting();
  const s = labels(strings);
  const tiles = h(
    "div",
    { className: "jb-grid", "aria-label": s.participants },
    h(
      "article",
      { className: "jb-tile" },
      h("p", null, s.local),
      ...Object.entries(snapshot.localTracks).map(([source, track]) =>
        h(Track, { key: source, track, local: true }),
      ),
    ),
    ...snapshot.participants
      .filter((p) => !p.local)
      .map((p) =>
        h(ParticipantTile, { key: p.connection, participant: p, strings }),
      ),
  );
  return h(
    "section",
    { className: "jb-meeting" },
    h("output", { "aria-label": "Connection state" }, snapshot.state),
    h("output", {"aria-label":"Recovery state",role:"status"}, snapshot.recovery ?? "inactive"),
    h("output", {"aria-label":"Media health"}, snapshot.mediaHealth.map(p=>p.state).join(", ")),
    h(Notice, { strings }),
    layout ? layout(tiles) : tiles,
    h(Toolbar, { strings }),
    h(DeviceChooser, { strings }),
  );
}
