# Provision one Project per site and environment

Map canonical site UUID and environment to one opaque Project, with provenance attestation at creation and explicit fresh identity for a clone. Keep hash-only credentials and stable receipts, with compare-and-rotate as the recovery path and immediate revocation of the old key. Serialize creation across commit and private no-clobber publication, so a post-commit file failure requires rotation and cannot publish an unaccepted key.
