---
paths:
  - "specs/**"
---

# XML blocks in SPEC.md and PLAN.md

Specs and plans are plain Markdown that may contain **XML blocks**: lowercase kebab-case
tags on their own lines that wrap and label material, e.g. `<db-model-types>` around a
code block. The tag name says what the enclosed content is and how to use it (types to
implement, an example to follow, a constraint); read it that way, and use the same
device in PLAN.md where a label helps.
