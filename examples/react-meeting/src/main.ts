import { createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";
import { MeetingProvider, MeetingSession, useMeeting } from "@jetbridge/react";
import { Meeting } from "@jetbridge/react-ui";
import "@jetbridge/react-ui/style.css";
const session = new MeetingSession();
function App() {
  const { snapshot } = useMeeting();
  const [room, setRoom] = useState("framework-acceptance");
  const [subject, setSubject] = useState<string>(crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  async function join() {
    setBusy(true);
    try {
      const result = await fetch("/join-token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ room, subject }),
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
      setBusy(false);
    }
  }
  return h(
    "main",
    null,
    h("h1", null, "Jetbridge React"),
    h(
      "label",
      null,
      "Room",
      h("input", {
        id: "room",
        value: room,
        onChange: (e) => setRoom(e.currentTarget.value),
      }),
    ),
    h(
      "label",
      null,
      "Subject",
      h("input", {
        id: "subject",
        value: subject,
        onChange: (e) => setSubject(e.currentTarget.value),
      }),
    ),
    h(
      "button",
      {
        id: "join",
        disabled: busy || !["idle", "closed"].includes(snapshot.state),
        onClick: join,
      },
      "Join",
    ),
    h(Meeting),
  );
}
createRoot(document.getElementById("app")!).render(
  h(MeetingProvider, { session }, h(App)),
);
window.addEventListener(
  "pagehide",
  () => void session.leave().catch(session.reportError),
);
Object.assign(window, { jetbridge: session });
