import { createApp, h, ref } from "vue";
import {
  createMeetingPlugin,
  MeetingSession,
  useMeeting,
} from "@jetbridge/vue";
import { Meeting } from "@jetbridge/vue-ui";
import "@jetbridge/vue-ui/style.css";
const session = new MeetingSession();
const app = createApp({
  setup() {
    const { snapshot } = useMeeting();
    const room = ref("framework-acceptance"),
      subject = ref<string>(crypto.randomUUID()),
      busy = ref(false);
    async function join() {
      busy.value = true;
      try {
        const result = await fetch("/join-token", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ room: room.value, subject: subject.value }),
        });
        const grant = await result.json();
        if (!result.ok) throw new Error(grant.message);
        await session.join(
          new URL("/signal", location.href.replace(/^http/, "ws")).href,
          grant,
        );
      } catch (e) {
        session.reportError(e);
      } finally {
        busy.value = false;
      }
    }
    return () =>
      h("main", [
        h("h1", "Jetbridge Vue"),
        h("label", [
          "Room",
          h("input", {
            id: "room",
            value: room.value,
            onInput: (e: Event) =>
              (room.value = (e.target as HTMLInputElement).value),
          }),
        ]),
        h("label", [
          "Subject",
          h("input", {
            id: "subject",
            value: subject.value,
            onInput: (e: Event) =>
              (subject.value = (e.target as HTMLInputElement).value),
          }),
        ]),
        h(
          "button",
          {
            id: "join",
            disabled:
              busy.value || !["idle", "closed"].includes(snapshot.value.state),
            onClick: join,
          },
          "Join",
        ),
        h(Meeting),
      ]);
  },
});
app.use(createMeetingPlugin(session));
app.mount("#app");
window.addEventListener(
  "pagehide",
  () => void session.leave().catch(session.reportError),
);
Object.assign(window, { jetbridge: session });
