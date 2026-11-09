# 0014 — Operator site/environment project identity

2026-11-09. Extend 0003 with a reusable local provisioning module, not an account
service or public project-creation API. A canonical site UUID plus environment
maps to one opaque Project, with hostname/label mutable independently. Clones
must deliberately obtain a fresh site UUID or environment; copied identity
cannot be distinguished by the service. Initial creation requires operator
attestation of identity provenance.

Store hash-only credentials and retained provisioning receipts. There is no
recoverable secret in the database. Repeat bootstrap returns metadata only;
explicit compare-and-rotate is the recovery interface for lost config. Rotation
immediately revokes prior active keys. Revoked keys/projects are never
reactivated by replay. This trades transparent secret replay and overlap for a
small interface with explicit recovery and no second plaintext secret store.

Use a per-identity MariaDB named lock spanning DB commit and private no-clobber
file publication, plus the existing Project row lock. Stage/fsync privately,
commit the hash/receipt, then publish. Filesystem and DB cannot atomically commit:
a post-commit crash may lose output and requires explicit rotation, while the
mapping remains stable. Never publish a nominally successful configuration
before accepting its credential hash. The operator runbook defines the failure
windows and private-file policy. No Suite enrollment or site-secret mutation is
part of this decision.
