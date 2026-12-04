# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase. Flock is a single-context repo.

## Before exploring, read these

- **`GLOSSARY.md`**: the domain vocabulary (Project, Room, Media Session, Subject, Grant, ...).
- **`docs/adr/`**: this repo's ADRs (`NNNN-<slug>.md`). Read the ones that touch the area you're about to work in. `0003-control-app-foundation.md` defines module ownership and frozen shared interfaces.
- For deeper background, read the architecture and relevant contracts in `docs/specs/`. Start with `docs/specs/spec.md`.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront. The `/domain-modeling` skill creates them lazily when terms or decisions actually get resolved.

## File structure

```
/
├── GLOSSARY.md
├── docs/adr/                ← ADRs
│   ├── 0001-phase-a-slice-1.md
│   └── 0003-control-app-foundation.md
├── docs/specs/              ← committed specifications
├── apps/flock_control/  ← Frappe control app (Python)
├── packages/                ← server (gateway), core (Finch SDK)
└── examples/
```

New ADRs take the next number in `docs/adr/`. Write specs from skills such as `/to-spec` to `docs/specs/<feature-slug>.md` and commit them. Keep issues and maps as local, untracked Markdown under `.scratch/<feature>/`.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing decision record, surface it explicitly rather than silently overriding:

> _Contradicts 0003 (control app foundation), but worth reopening because…_
