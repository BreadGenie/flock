import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync } from "node:fs";
for (const framework of ["react", "vue"])
  test(
    "installed " +
      framework +
      " bindings and UI import, construction and SSR are inert",
    () => {
      const cwd = new URL(
        "../examples/" + framework + "-meeting/",
        import.meta.url,
      );
      for (const pkg of ["sdk-core", framework, framework + "-ui"])
        assert.equal(
          lstatSync(
            new URL("node_modules/@jetbridge/" + pkg, cwd),
          ).isSymbolicLink(),
          false,
        );
      const code =
        framework === "react"
          ? `const {createElement:h}=await import('react');const {renderToString}=await import('react-dom/server');const {MeetingProvider}=await import('@jetbridge/react');const {Meeting}=await import('@jetbridge/react-ui');const html=renderToString(h(MeetingProvider,null,h(Meeting)));if(!html.includes('Microphone'))throw Error('SSR missing UI');`
          : `const {createSSRApp}=await import('vue');const {renderToString}=await import('@vue/server-renderer');const {createMeetingPlugin}=await import('@jetbridge/vue');const {Meeting}=await import('@jetbridge/vue-ui');const app=createSSRApp(Meeting);app.use(createMeetingPlugin());const html=await renderToString(app);if(!html.includes('Microphone'))throw Error('SSR missing UI');`;
      execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `
 await import('${framework}');
 for(const key of ['WebSocket','navigator','localStorage','window','document','fetch','RTCPeerConnection','Worker','EventSource','XMLHttpRequest','indexedDB'])Object.defineProperty(globalThis,key,{get(){throw Error('SSR effect: '+key)},configurable:true});
 const {MeetingSession}=await import('@jetbridge/sdk-core');new MeetingSession();
 ${code}`,
        ],
        { cwd, stdio: "pipe", env: { ...process.env, NODE_ENV: "production" } },
      );
    },
  );
