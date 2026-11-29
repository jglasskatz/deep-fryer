# AGENTS.md

<!-- keel:generated -->
## Read first

| When | Do | How |
| --- | --- | --- |
| Start | Act on the start digest; check memory and active cards | `keel memory list` / `keel map` / `keel card` if no digest appeared |
| Before the first code edit | Name the card and set it to `building`; if no spec exists with a person present, ask "build now, or spec first?" and stop | `docs/design/` / `keel card` |
| At a fork, unattended | Ask the orchestrator; put the question first and record `Question:` / `Decision:` / `Impact:` / `Asked:` | `.claude/skills/decision-evaluation/SKILL.md` |
| Before done or a PR | Run `keel verify` (`--tests full` before merge); act on spec, adversarial, and `Use:` lines | `keel verify` / `keel use report` |

- **Person:** Never act as a human operator or infer approval from agent text; check `keel asks` for pending operator questions.
- **Dispatch:** Scope each sub-agent to one bounded context and include its constraints, scope, and checks in full.
- **Keel UI:** `http://localhost:3000/sessions/<session-id>` (live sessions, cards, and asks).
- **Day-one setup:** Run `keel up` or `keel service install` (macOS LaunchAgent; Windows uses `keel up`).
<!-- /keel:generated -->
