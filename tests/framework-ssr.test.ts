import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { createSSRApp, h } from "vue";
import { renderToString as renderVue } from "@vue/server-renderer";
import { MeetingProvider, useMeeting } from "@jetbridge/react";
import {
  createMeetingPlugin,
  useMeeting as useVueMeeting,
} from "@jetbridge/vue";
import { MeetingSession } from "@jetbridge/sdk-core";
test("React and Vue SSR expose an inert session through their public bindings", async () => {
  const session = new MeetingSession();
  const Probe = () =>
    React.createElement("p", null, useMeeting().snapshot.state);
  assert.match(
    renderToString(
      React.createElement(
        MeetingProvider,
        { session },
        React.createElement(Probe),
      ),
    ),
    /idle/,
  );
  const app = createSSRApp({
    setup() {
      const { snapshot } = useVueMeeting();
      return () => h("p", snapshot.value.state);
    },
  });
  app.use(createMeetingPlugin(session));
  assert.match(await renderVue(app), /idle/);
});
test("public UI exports render accessible controls and replaceable layouts in SSR", async () => {
  const { Meeting } = await import("@jetbridge/react-ui");
  const html = renderToString(
    React.createElement(MeetingProvider, null, React.createElement(Meeting)),
  );
  assert.match(html, /Meeting controls/);
  assert.match(html, /Microphone/);
  assert.match(html, /Device/);
  const { Meeting: VueMeeting } = await import("@jetbridge/vue-ui");
  const app = createSSRApp(VueMeeting);
  app.use(createMeetingPlugin());
  assert.match(await renderVue(app), /Meeting controls/);
});
