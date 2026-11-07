# Local Suite pilot

The dedicated Suite pilot supports approved groups of up to 25 on this devbox. It has its own
new Suite site, provisioned project, accounts, room and supervised processes.
Production and existing Suite site configuration are untouched. Public-service
launch work is deferred until Suite has proved reliable in daily use.

Open **http://127.0.0.1:18082/meet/internal-sdk/hqny-rptu-ismu** on the devbox.
The two normal Suite users and passwords are in the ignored owner-readable file
`.dev/suite-pilot/private/accounts.json`. Use separate browser profiles/windows
for separate accounts. The first account owns the room; the second is approved.
Four additional automated test users are in the separate ignored owner-readable
`.dev/suite-pilot/private/group-accounts.json`; the original account file is unchanged.
The JSON also contains the current room URL; it survives service restarts.

If your browser runs on another computer, forward the private app/signaling
ports to that computer, keeping these same local port numbers:

```sh
ssh -L 18082:127.0.0.1:18082 -L 18083:127.0.0.1:18083 <your-devbox-ssh-host>
```

Then open the localhost URL there. Media uses public UDP to the devbox's
103.48.90.246:50576 or authenticated TURN on 13479; SSH carries app/signaling,
not media. App/control listeners remain loopback-only. TURN allows only the
SFU addresses and has bounded allocations. There is no public onboarding/API
deployment or temporary public tunnel. TURN TCP is configured as a fallback;
the persistent pilot's forced-relay check selects UDP.

## Everyday behavior

- Join receive-only, then enable microphone/camera or explicitly share a screen.
  Joining from a new page/browser moves that account's call there, after the
  old endpoint is fenced and closure is proved. Automatic recovery retains its
  existing activation; it cannot silently move to another one.
- Leave stops local capture and closes the endpoint in the service. Join becomes
  available after the bounded closure request finishes. A fresh join remains
  in the same call while another participant stays connected.
- The host can Remove participant, then explicitly Allow to join. Removal
  revokes membership and old grants; it does not permanently ban the account.
  A removed member must Leave its closed activation before joining again.
- End call stops the current media session. Start next call appears after stop
  proof and creates a new incarnation under the same room. Members close their
  old activation with Leave, then Join the next call.
- An expired login cannot obtain fresh authority. After logging in again, open
  the room and explicitly Join; capture does not restart merely because login
  returns. Unknown service outcomes remain unavailable until reconciled.

This is the internal SDK page, not a replacement for ordinary Meet links.
Use the provided deep link. The pilot is restricted to its configured signed-in
accounts and dedicated plaintext-policy rooms. Named tiles show microphone and
speaking state; screenshares appear above the responsive camera grid. Application E2EE,
recording/transcription are excluded; rooms requiring those
policies fail closed. Screen picking and broad physical-device quality still
need human qualification. No extra recovery engine or repair buttons were added.

## Run and stop

From the Jetbridge repository:

```sh
./scripts/suite-pilot.sh status
python3 scripts/check-suite-pilot-assets.py
./scripts/suite-pilot.sh stop
./scripts/suite-pilot.sh start
journalctl --user -u jetbridge-suite-local-pilot --no-pager -n 30
```

The user service owns the native gateway, private control worker, Suite web
worker and dedicated coturn. It leaves the existing dev stack alone. Stopping it
does not delete the accounts, project, room or endpoint fences. Setup is
idempotent and does not reset credentials:

```sh
.dev/control-bench/env/bin/python scripts/setup-suite-pilot.py
PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 node_modules/.bin/tsx scripts/check-suite-pilot.ts
PILOT_CHECK_ICE=relay PLAYWRIGHT_HOST_PLATFORM_OVERRIDE=ubuntu24.04-x64 node_modules/.bin/tsx scripts/check-suite-pilot.ts
```

The check logs in through the real login form, uses synthetic media, verifies
decoded audio/moving video in both directions, then leaves both accounts out of
the call. The private site/source snapshot is under `.dev/suite-pilot`; the
control database and framework dependencies reuse our existing owned development
bench. Framework login assets are built from the pinned framework revision and copied
with their manifests into an owned immutable pilot snapshot. Other local
framework builds cannot change them. No existing site was enrolled or migrated.

## Next use

Start with actual speech and cameras on two machines, using headphones. Confirm
mute, Leave/rejoin, host removal/readmission and end/next call. Record the browser,
network, visible symptom and approximate time for problems. The next gate is
human daily-use evidence; the automated call checks do not establish physical
sound quality, mouth-to-ear latency or home/cellular robustness.

The earlier adapter update was applied in the original Suite source. This group
update changes only the pilot snapshot. The cumulative reviewed delta is
`suite-everyday-adapter.patch` with its baseline manifest, regenerated from the
same verified baseline; its new postimages describe the pilot snapshot. Stop
the pilot to disable it. Never reset the original working tree or remove retained
authority fences. See [group-call evidence](group-calls-evidence.md) for the
three- and six-account login, decoded-media and host-control qualification.

## Login asset repair

If login is unstyled or scripts fail, run `python3 scripts/check-suite-pilot-assets.py`.
`python3 scripts/pilot_assets.py` repairs the owned snapshot from a private build
of the pinned framework source; no existing external bench is modified. Rerunning
setup also checks the snapshot without resetting accounts. Hard-refresh the
browser after repair. Login remains required; credentials stay in the private
accounts file.

## Share with a temporary link

On the devbox, run `./scripts/suite-pilot.sh share --hours 4`, then send the
printed room URL privately to approved pilot members. The default expiry is
four hours; the maximum is 24. Members need their Suite account and password,
a current browser, and permission to use their microphone/camera. Open the room link and sign in; a signed-out member link redirects to login
and returns to the room. Anonymous lobby entry on the private pilot requires
an explicit `?guest=1` link and enabled room/site guest policy. Guest admission
is blocked at the sharing proxy. The ten normal
team accounts (Pilot Team 01–10) are in the ignored, mode-0600 file
`.dev/suite-pilot/private/team-accounts.json`; never copy passwords into logs.
Use `./scripts/suite-pilot.sh share-status` to inspect the current share and
`./scripts/suite-pilot.sh unshare` to close it immediately. Unshare is idempotent.
Stopping the pilot also unshares it. After reboot, sharing stays off.

`./scripts/suite-pilot.sh share --dry-run` exercises the same proxy and room/WS
verification on **http://127.0.0.1:18085** without starting Cloudflare. Unshare it
before switching to a public share. The share service owns the loopback proxy
and tunnel together, so expiry, failure and service stop close both. It is
separate from the everyday pilot service to keep the ordinary loopback pilot
available. Saved `host_name`, authority API and signaling configuration are never
rewritten: only browser admission responses receive the proxy's signaling
origin. Existing 18082/18083 SSH forwarding keeps working.

Sharing carries HTTPS and WebSocket signaling only. **UDP 50576 or authenticated
TURN 13479 must be reachable from each member's network**; the tunnel carries no
media. The link exposes login, this room, required public assets and a small
allowlist of authenticated pilot methods. Desk, arbitrary APIs, signup, password
reset and guest admission are blocked. Login is limited to 10 attempts per
minute per connecting IP, in addition to framework checks. Keep the link private.

To provision the ten accounts idempotently through the owned setup path:

```sh
pilot_repo="$PWD"
(cd .dev/suite-pilot/bench/sites &&
  PYTHONPATH="$pilot_repo/.dev/suite-pilot/source:$pilot_repo/.dev/suite-adapter/python-deps:$pilot_repo/.dev/control-bench/apps/frappe" \
  "$pilot_repo/.dev/control-bench/env/bin/python" "$pilot_repo/scripts/setup-suite-team-accounts.py")
```

Provisioning preserves existing passwords and the original `accounts.json`.
The room remains limited to 25 participants; team members are approved members,
with no host or cohost role. Reload the pilot web worker after provisioning if
it was already running, so its configuration cache sees the new members.

The browser qualification wrapper uses an owned temporary directory under
`/dev/shm` by default (or under `TMPDIR` when supplied), then removes it on exit.
This avoids this host's separate `/tmp` user quota, which can fail Chromium's
shared video buffer allocation even when `df` reports free space. For other
browser gate commands, export `TMPDIR` to an owned directory on a filesystem
with sufficient space; record allocation failures separately from host PSI.

Pilot member grants use control's five-minute bound, matching the guest grant
ceiling. The SDK refreshes authority before expiry and rotates ICE allocations;
the former one-minute pilot grant caused repeated group-wide video replacement
as six participants renewed independently. Moderation still closes current
endpoints immediately. Logout/session expiry prevents the next refresh; already
issued authority can live until its bounded expiry. Longer-call credential
rotation remains covered by the separate renewal browser tests.

The asset check also compares the SDK embedded in the pilot's source maps with
`packages/sdk-core/dist/index.js`. Pilot start and sharing refuse a stale or
unverifiable bundle. The prior server process had remained running since
November 13; restarting it exposed the obsolete bundle's incompatibility with
Batch C daily-state fields.

To refresh an already prepared owned frontend dependency tree, run:

```sh
yarn build
cp -a packages/sdk-core/dist/. .dev/suite-pilot/source/node_modules/@jetbridge/sdk-core/dist/
cp -a packages/vue/dist/. .dev/suite-pilot/source/node_modules/@jetbridge/vue/dist/
npm --prefix .dev/suite-pilot/source/frontend run build
python3 scripts/check-suite-pilot-assets.py
```

These commands require the isolated snapshot's frontend dependencies. They do
not install into or build the source Suite checkout. Restart the pilot after a
server upgrade so its gateway and control workers run the qualified revision.

The share browser check launches one browser process per simulated participant,
matching independent devices. In matched quiet-host probes, one Chromium fake
camera shared across three contexts delivered about 20/6/6 fps; independent
processes delivered about 20 fps each. Camera constraints and every media
assertion remain unchanged.

Room collaboration now uses authorized room-data channels: chat (2,000 characters), host-only chat, a shared pin, reactions, raised hands and one-vote polls. Hosts and cohosts moderate channels; server grants and policies enforce restrictions. See [room collaboration evidence](room-collaboration-evidence.md).

## Live captions

The pilot captions button subscribes that participant to attributed live text.
Signed-in and admitted guest grants explicitly include `use_captions`. Rooms
requiring E2EE refuse captions. Caption status appears alongside the live text.

The local caption server is reached through the user unit
`jetbridge-stt-tunnel`, at `http://127.0.0.1:18090` (`/v1/realtime` for
WebSocket transcription). The credential lives at `.dev/stt/api-key`. Pass
only its path. The remote server is shared. Automated tests use a local stand-in.
If the tunnel is down, report it without restarting or modifying the remote host.

From the Jetbridge root, build the packages, refresh the SDK bundle if needed,
and verify the hash-pinned decoder. The pilot gateway registers demand in the
`pilot` pool. A separate user service runs the decoder, the pinned Silero
model in `packages/live-speech/assets/silero-vad/` and the caption-server
client.

```sh
yarn build
python3 scripts/install-caption-decoder.py
./scripts/suite-pilot.sh start
STT_URL=http://127.0.0.1:18090 \
STT_API_KEY_FILE="$PWD/.dev/stt/api-key" \
./scripts/processing-worker.sh start pilot
./scripts/processing-worker.sh status pilot
```

Use `./scripts/processing-worker.sh stop pilot` to stop the worker independently.
The caption UI reports unavailable during worker loss and resumes when a worker
claims the next attempt. The pilot gateway and the media call stay running.

For a development gateway, start it with `JETBRIDGE_PROCESSING_POOL=dev`.
Start `./scripts/processing-worker.sh start dev` with the development caption
server origin and key file. Automated caption tests provision an isolated pool
and launch the worker with the local stand-in. The worker role and STT secrets
are supplied by file. [Decision 0024](decisions/0024-processing-workers.md)
describes cross-host TLS and the scoped track channel.
