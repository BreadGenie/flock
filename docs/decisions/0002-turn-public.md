# 0002: Native TURN and public development profile

This slice adds a user-space native coturn process to the independent Jetbridge stack. It does not change the architectural limits in decision 0001 or complete Phase A's wider release gates.

## Build and ownership

`build-coturn.sh` pins coturn 4.18.0, OpenSSL 3.5.9 LTS and libevent 2.1.13-stable. Source URLs, licenses, revisions where available and SHA256 digests are in `scripts/turn-sources.json` and copied into the artifact manifest. OpenSSL's HTTPS SHA256 sidecar and libevent's GitHub asset digest were checked. Coturn publishes no archive signature/checksum asset for this release: its tag revision and HTTPS archive digest are pinned locally, not independently signature-verified. No native patches. Packed SDK archives are generated locally and now gitignored, matching the requirement not to commit build outputs; setup creates the archive before the independent example installs it. Build/install output stays under ignored `.dev/`. gcc is selected explicitly because this host's `cc` wrapper targets musl; pkg-config needs the host-local system library path. No sudo, Docker or system dependency installation.

`dev.sh` owns only processes recorded with matching command and working directory. A separate cloudflared quick-tunnel process uses the installed executable; the host's existing tunnel is untouched. All listener/range ports are configurable. Runtime secrets and self-signed certificate/key are generated in `.dev/data`; TURN config contains the secret and is mode 0600. Secrets and build output must never enter Git.

## TURN authority and peer restrictions

Only an admitted, authenticated signaling join receives TURN REST credentials. Username is `grant-expiry:project:subject:jti`, password is base64 HMAC-SHA1 with a random shared secret. The REST expiry equals the signed grant expiry. This is attributable, bounded TURN allocation authority, not a cryptographic restriction on destination ports or an immediate revocation mechanism. Existing allocations may survive credential expiry until their allocation lifetime ends (maximum 300 seconds); the gateway still closes its SFU transports at grant expiry under the existing Node-timer limitation.

Use-auth-secret, fingerprint and realm jetbridge.local are configured. Coturn 4.18.0 removed the `no-cli` flag. The admin CLI remains available by explicit opt-in through the `cli` setting, with `cli-ip`, `cli-port`, and `cli-password` for listener configuration. No anonymous allocation. UDP relay allocations support client UDP, TCP and TLS access; `no-tcp-relay` disables RFC 6062 relay allocations, not TURN client TCP access. Quotas bound the synthetic demo's allocations.

Deny all IPv4 and IPv6 peer addresses, then allow only the SFU announced IPv4. Coturn allow rules override denies. In public mode the explicit exception is 103.48.90.246. Coturn automatically whitelists the private side of an external-ip mapping, so 172.16.0.2 is also an exception: this is the colocated SFU address. Wire tests confirm that exception and rejection of other private/metadata peers. This permits any UDP port on that host, not just SFU 50000; separating SFU and TURN network namespaces or a peer-port firewall is needed for tighter isolation. The development loopback profile explicitly allows 127.0.0.1 and `allow-loopback-peers` for the local SFU. It can therefore relay to other UDP ports on that one address: coturn peer IP rules do not constrain peer port. Do not expose the loopback profile. The public relay uses 172.16.0.2 locally with `external-ip=103.48.90.246/172.16.0.2`; this requires port-preserving inbound NAT and possibly NAT hairpin for a colocated SFU. The automatic private mapping exception is documented explicitly; no broader private subnet is allowed.

## Browser path and certificates

Public mode announces the public SFU address, with configurable bind/announced addresses; loopback remains default. A Jetbridge-owned quick tunnel forwards HTTPS demo and WebSocket signaling through a single origin. Gateway backend APIs are never proxied. Demo admission checks the exact generated public Origin as well as local origins. The demo remains an intentionally open synthetic alpha admission service: anyone knowing the URL can obtain a demo grant. Use synthetic identities/media only. Quick tunnels are ephemeral and have no uptime promise.

The SDK uses authenticated iceServers in both mediasoup-client transports. `new Call({iceTransportPolicy:'relay', turnTransport:'udp'|'tcp'|'tls'})` forces relay and can select the TURN client protocol. The demo exposes these as `?ice=relay&turn=udp` (or tcp/tls). `selectedCandidates()` exposes selected local/remote candidates for diagnosis.

A self-signed TURN TLS certificate is development-only. Ordinary browser `turns:` trust must be tested independently of page HTTPS; ignoreHTTPSErrors is not an assurance of TURN certificate acceptance. A real deployment needs a trusted certificate and hostname in TURN URLs. The evidence file distinguishes raw TLS testing, browser rejection, and any explicitly bypassed browser certificate test.

## Qualification

See `docs/turn-public-evidence.md` for actual results and external-network steps. Loading HTTPS through a tunnel establishes neither direct UDP nor TURN reachability. Same-host public-IP observations are hairpin tests only; external TCP probes do not qualify UDP media. No external call is claimed without an actual off-machine media endpoint.
