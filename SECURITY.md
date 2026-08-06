# Security Policy

## Status

UniChat is **experimental / pre-1.0**. Treat it as a local developer tool. Default binding is **loopback only** (`127.0.0.1`); it is not designed as a multi-tenant internet-facing service.

## Reporting a vulnerability

Please report security issues **privately**:

1. Prefer **GitHub Security Advisories** (private vulnerability reporting) when the repository has them enabled.
2. Otherwise contact the **maintainers** through a private channel (do not file a public issue with exploit details).

Include:

- Affected version / commit
- Environment (OS, Node version)
- Clear reproduction steps
- Impact (what an attacker could do)

You should receive an acknowledgment when maintainers are available. Please allow reasonable time for a fix before public disclosure.

## In scope

We especially care about issues that break UniChat’s safety model:

| Area | Examples |
|------|----------|
| **Sandbox escapes** | Agent or test process writing outside allowlisted isolation paths despite sandbox; bypass of seatbelt/`bwrap`/env confinement |
| **Path traversal / path safety** | Escaping project roots, symlink/parent-symlink tricks, case/Unicode collisions that mis-apply or overwrite wrong files |
| **Apply journal integrity** | Incomplete apply leaving the live tree corrupted without recovery; rollback failures; quarantine bypass; concurrent apply races |
| **Auth / token** | Unauthorized API use when auth is enabled; token leakage via logs or predictable storage permissions; Host/Origin checks bypassed for non-loopback abuse |
| **Isolation model** | Hardlink of writable project files; live `.git` copy; two writers on the user’s live tree; applying without gates when gates were required |
| **FS mediation** | Client `fs/*` or roots used to reach host paths outside policy |

## Out of scope

- **Agent LLM jailbreaks alone** — tricking Grok/Codex into unsafe *text* advice without a UniChat isolation/apply/sandbox bypass. Prompt injection of third-party models is expected residual risk; UniChat mitigates by isolation, RO review, gates, and journaled apply, not by perfect model alignment.
- Issues only present with **`UNICHAT_ALLOW_INSECURE=1`** or **`UNICHAT_DISABLE_SANDBOX=1`** when those flags are intentional operator choices (still report if the flags are easier to set by accident than documented).
- Vulnerabilities in **upstream** Grok/Codex CLIs or the ACP adapter that UniChat cannot reasonably mitigate (file upstream; note here if UniChat should pin or work around).
- Social engineering or physical access to a machine that already holds the API token and project paths.

## Local deployment notes

- Web UI/API binds to **`127.0.0.1`** by default.
- API auth uses a shared token from `UNICHAT_API_TOKEN` or `$UNICHAT_DATA/api-token` (auto-created, mode `0600`). Disable only with `UNICHAT_ALLOW_INSECURE=1`.
- OS sandbox (macOS `sandbox-exec`, Linux `bwrap` when available) is best-effort write confinement — not a perfect multi-tenant jail.
- Data directory defaults to `~/.unichat` (`UNICHAT_DATA`). Protect this directory; it holds SQLite history, run isolations, journals, and the API token.

## Design references

Safety architecture (isolation, RO Codex review, deterministic gates, journaled apply) is specified in:

- [AGENTS.md](AGENTS.md) — hard invariants  
- [docs/DESIGN.md](docs/DESIGN.md) — full design  
- [docs/STABILIZATION.md](docs/STABILIZATION.md) — auth, sandbox, recovery notes  

## Thank you

Responsible reports help keep UniChat safe for developers who trust it with real project trees.
