# Draft feature request — Optional REST allocation deadline

A deployment that issues time-limited TURN REST usernames may want the authenticated credential deadline to limit relay authority for the entire allocation. Support an opt-in REST-only profile that commits to that behavior. Existing deployments would retain their current REST semantics by default.

For the opt-in profile, use the authenticated expiry as the allocation's absolute deadline. Document how it interacts with the requested and configured allocation lifetime, second-level rounding, already queued output, and mobility or unsupported relay transports. Test the advertised lifetime, that legitimate renewal uses a fresh allocation where required, and that the old allocation forwards no new application datagrams after the deadline within the documented scheduler margin. Existing authentication and permission decisions should remain in force regardless of the setting.

An in-process deadline would let deployments retire their separate admin supervisor and would avoid operator dependence on a text-formatted session list. Request feedback on compatibility and whether the TURN REST specification should describe this as an explicit deployment mode.
