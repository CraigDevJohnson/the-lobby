# Triage labels

This repo maps each canonical role to the GitHub label with the same name. The labels are `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`.

For the shared role definitions, read `docs/agents/triage-labels.md` in the Home checkout mapped as `workspace` in T3. If no Home checkout is mapped, use the configured Home checkout (normally `~/Projects/workspace`). In a standalone clone without Home, use the project guidance on this page.

## Priority labels

Priority is separate from the triage role. An issue carries at most one.

| Label | Meaning |
| ----- | ------- |
| `P0`  | Emergency: data loss, a security bypass, or the site unusable |
| `P1`  | High: blocks planned work, needs attention soon |
| `P2`  | Medium: normal priority |
| `P3`  | Low: nice to have |
