# Vendored agent skills

UniChat vendors the following MIT-licensed skills so agents can use them offline.

| Source | License | Location in this repo |
|--------|---------|------------------------|
| [cursor/plugins pstack](https://github.com/cursor/plugins/tree/main/pstack) | MIT, Copyright (c) 2026 Lauren Tan | `.cursor/skills/` (pstack skill folders) and `third_party/pstack/` |
| [poteto/how](https://github.com/poteto/how) | MIT, Copyright (c) 2026 Lauren Tan | `.cursor/skills/how/` and `third_party/how/` |

pstack also ships a shorter `how` skill. That copy is kept as `.cursor/skills/how-pstack/` so the dedicated poteto/how skill can keep the `how` name.

License texts are copied next to each upstream README under `third_party/`.
