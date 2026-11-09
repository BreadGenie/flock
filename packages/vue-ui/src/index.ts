import {
  h,
  defineComponent,
  ref,
  computed,
  type PropType,
  type VNode,
} from "vue";
import { useMeeting, useTrack, type Participant } from "@jetbridge/vue";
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
const stringProp = {
  type: Object as PropType<Partial<Strings>>,
  default: () => ({}),
};
export const Track = defineComponent({
  props: { track: Object as PropType<MediaStreamTrack>, local: Boolean },
  setup(props) {
    const element = ref<HTMLMediaElement | null>(null);
    const playback=useTrack(
      element,
      computed(() => props.track),
    );
    return () =>
      props.track
        ? h("span", [h("video", {
            ref: element,
            autoplay: true,
            playsinline: true,
            muted: props.local,
            hidden: props.track.kind === "audio",
            "aria-label": props.track.kind === "audio" ? "Audio" : "Video",
          }), playback.blocked.value ? h("button",{type:"button",onClick:playback.retry},"Enable playback") : null])
        : null;
  },
});
export const ParticipantTile = defineComponent({
  props: {
    participant: { type: Object as PropType<Participant>, required: true },
    strings: stringProp,
  },
  setup(props) {
    const { snapshot } = useMeeting();
    return () =>
      h(
        "article",
        { class: "jb-tile", "aria-label": props.participant.subject },
        [
          h("p", props.participant.subject),
          ...snapshot.value.remoteTracks
            .filter((t) => t.connection === props.participant.connection)
            .map((t) => h(Track, { key: t.id, track: t.track })),
        ],
      );
  },
});
export const Notice = defineComponent({
  props: { strings: stringProp },
  setup(props) {
    const { snapshot } = useMeeting();
    return () => {
      const error = snapshot.value.error;
      return error
        ? h(
            "p",
            { role: "alert", "data-code": error.code ?? "unknown_error" },
            { ...defaultStrings, ...props.strings }.notice(
              error.code ?? "unknown_error",
              error.message,
            ),
          )
        : null;
    };
  },
});
export const Toolbar = defineComponent({
  props: { strings: stringProp },
  setup(props) {
    const { session, snapshot } = useMeeting();
    const busy = ref(false);
    const run = async (fn: () => Promise<unknown>) => {
      busy.value = true;
      try {
        await fn();
      } catch (e) {
        session.reportError(e);
      } finally {
        busy.value = false;
      }
    };
    return () => {
      const s = { ...defaultStrings, ...props.strings };
      return h("div", { role: "toolbar", "aria-label": s.controls }, [
        ...(["mic", "camera", "screen"] as const).map((source) =>
          h(
            "button",
            {
              type: "button",
              disabled: busy.value || snapshot.value.state !== "joined",
              "aria-pressed": !!snapshot.value.localTracks[source],
              onClick: () =>
                run(() =>
                  session.setSource(
                    source,
                    !snapshot.value.localTracks[source],
                  ),
                ),
            },
            s[source],
          ),
        ),
        h(
          "button",
          {
            type: "button",
            disabled:
              busy.value || (["idle", "closed"].includes(snapshot.value.state) && snapshot.value.recovery !== "recovering"),
            onClick: () => run(session.leave),
          },
          s.leave,
        ),
      ]);
    };
  },
});
export const DeviceChooser = defineComponent({
  props: { strings: stringProp },
  setup(props) {
    const { session, snapshot } = useMeeting();
    const devices = ref<MediaDeviceInfo[]>([]);
    const busy = ref(false);
    const run = async (fn: () => Promise<unknown>) => {
      busy.value = true;
      try {
        await fn();
      } catch (e) {
        session.reportError(e);
      } finally {
        busy.value = false;
      }
    };
    return () => {
      const s = { ...defaultStrings, ...props.strings };
      return h(
        "fieldset",
        { disabled: busy.value || snapshot.value.state !== "joined" },
        [
          h("legend", s.devices),
          h(
            "button",
            {
              type: "button",
              onClick: () =>
                run(async () => {
                  devices.value = await session.devices();
                }),
            },
            s.refresh,
          ),
          ...(["mic", "camera"] as const).map((source) =>
            h("label", [
              s[source],
              h(
                "select",
                {
                  "aria-label": s[source] + " device",
                  value: snapshot.value.localTracks[source]?.getSettings().deviceId ?? "",
                  onChange: (e: Event) =>
                    run(() =>
                      session.selectDevice(
                        source,
                        (e.target as HTMLSelectElement).value,
                      ),
                    ),
                },
                [
                  h("option", { value: "", disabled: true }, s.devices),
                  ...devices.value
                    .filter(
                      (d) =>
                        d.kind ===
                        (source === "mic" ? "audioinput" : "videoinput"),
                    )
                    .map((d, i) =>
                      h(
                        "option",
                        { value: d.deviceId },
                        d.label || s[source] + " " + (i + 1),
                      ),
                    ),
                ],
              ),
            ]),
          ),
        ],
      );
    };
  },
});
export const Meeting = defineComponent({
  props: { strings: stringProp },
  setup(props, { slots }) {
    const { snapshot } = useMeeting();
    return () => {
      const s = { ...defaultStrings, ...props.strings };
      const state = snapshot.value;
      const tiles = h(
        "div",
        { class: "jb-grid", "aria-label": s.participants },
        [
          h("article", { class: "jb-tile" }, [
            h("p", s.local),
            ...Object.entries(state.localTracks).map(([source, track]) =>
              h(Track, { key: source, track, local: true }),
            ),
          ]),
          ...state.participants
            .filter((p) => !p.local)
            .map((p) =>
              h(ParticipantTile, {
                key: p.connection,
                participant: p,
                strings: props.strings,
              }),
            ),
        ],
      );
      return h("section", { class: "jb-meeting" }, [
        h("output", { "aria-label": "Connection state" }, state.state),
        h("output", {"aria-label":"Recovery state",role:"status"}, state.recovery ?? "inactive"),
        h("output", {"aria-label":"Media health"}, state.mediaHealth.map(p=>p.state).join(", ")),
        h(Notice, { strings: props.strings }),
        slots.layout ? slots.layout({ tiles }) : tiles,
        h(Toolbar, { strings: props.strings }),
        h(DeviceChooser, { strings: props.strings }),
      ]);
    };
  },
});
