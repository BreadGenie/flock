---
status: accepted
---

# Quarantine unprovable checkpoints with operator custody

An invalid FIFO head blocks delivery until an explicit, authenticated quarantine transaction records the exact checkpoint identity, bytes, digest, reproduced rejection and zero-charge disposition. Only the accepted prefix can advance, including an exact retry of an authorized quarantine, so a lost response cannot silently discard or alter usage. The narrowly scoped duration-accumulator-reset amendment also requires a known fixed defect and a matching prior accepted high water.
