# Harness session extras (T-HARNESS-SESSION, E81)

**What this is.** Stub. Design in progress. Full spec follows: promises, rules, good/bad scenarios, where the code differs today, and the test that fails today.

**Asked (operator, 2026-12-27).** *"can minion include its its session details if its part of harness constructs, such as grok projects. Each harness seems to have its own ontology, so this is something that should be considered an auxiliary set of representations that don't port to every agent session"*

**Decided already (do not re-open).** Universal AI session does not grow required fields. New noun **harness extras**: optional bag keyed by harness id. Missing bag = no extra UI. First slice **Grok**, surface = Activity **agent page** only. Grok’s session-folder grouping is **not** Minion Project. Subagents stay nested (AG3). AG7: no prompt text, no chat, no args with secrets. Glance / MCP / Phone: Proposed, not built.
