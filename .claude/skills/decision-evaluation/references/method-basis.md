# Method basis and limits

Research checked 2026-10-29. These methods inform the advisory procedure; they do not replace
Keel's authority checks or install another workflow engine.

- [Atlassian DACI](https://www.atlassian.com/team-playbook/plays/daci): distinguish the driver,
  decision owner, contributors and people informed. Keel keeps its existing approval rules;
  this skill does not require every project to adopt a new role hierarchy.
- [Amazon 2016 shareholder letter](https://www.aboutamazon.com/news/company-news/2016-letter-to-shareholders):
  use a lighter process for genuinely reversible choices; surface material goal misalignment.
  Reversibility is evaluated within existing authorization, never as a substitute for it.
- [MADR](https://adr.github.io/madr/): preserve context, decision drivers, alternatives,
  rationale and consequences in existing design/ADR records, plus how the outcome will be checked.
- [Rust RFC template](https://github.com/rust-lang/rfcs/blob/main/0000-template.md): for consequential
  choices, inspect drawbacks, prior art, alternatives and the consequences of doing nothing.
  Ordinary implementation work does not need a full RFC.
- [LangGraph interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts): durable
  human-input workflows need explicit resume state and care with repeated side effects. This is
  a comparison point for Keel's existing question-wait/admission checks, not a proposal to add LangGraph.

The decision method should be assessed by useful decisions surfaced, unnecessary interruptions
avoided, correct authority attribution and recovery without duplicate actions. Structural schema
validation alone cannot establish these behaviors. A human-approved outcome may still need fresh
execution-time checks after scope, source or permissions change.
