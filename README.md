# Precedent

**Decision memory for Jira and Confluence.** Precedent remembers what your team decided, and why, and warns you
when new work quietly contradicts it: in the Jira work item, in Rovo Chat, and in your coding agent over MCP.

Built on Atlassian Forge for Codegeist 2026 · Runs on Atlassian (no egress, no external API keys).

| | |
|---|---|
| **Capture** | Confluence `/decision` items are recorded automatically. Decisions implied in prose ("after discussion we agreed…") and in Jira comments go to a review inbox. Or tell the Rovo agent: "Log a decision…" |
| **Catch** | Every new or edited Jira work item is checked against all active decisions. The Precedent panel shows conflicts with evidence, the original rationale, and who to talk to (Teamwork Graph). |
| **Ask** | The **Precedent** Rovo agent answers "why do we…?" with citations, and supersedes decisions without losing history. |
| **Everywhere** | The same tools are served by a Rovo MCP server, so Claude Code, Cursor and other agents can check precedent before writing code. |

---

## For judges: try it in five minutes

1. **Install** with the installation link from the Devpost submission. Install it on **Jira** (the required app), then
   connect **Confluence** when you're prompted, or later from *Admin → Apps → Connected apps*. Approve the scopes.
   Rovo must be enabled on the site to use the agent.
2. **Create a decision.** In Confluence, create a page called *"Identity: architecture decisions"*. Type `/decision`
   and add: `SAML single sign-on is only available on the Enterprise plan, because SSO support costs us ~$40/seat/yr.`
   Publish it. Within a minute or so it appears in **Apps → Decision Log** (Jira or Confluence), and in the page's
   **Decisions** byline.
   *(Shortcut: Decision Log → Settings → "Capture decisions from a page" with the page URL.)*
3. **Trigger a conflict.** In Jira, create a work item: *"Add Google SSO to the Free plan to improve sign-up
   conversion."* The **Precedent** section at the bottom of the work item's right-hand column shows a red
   *1 conflict* label within a minute. Expand it to see **DEC-1**, the evidence, the original rationale and who to
   talk to. With auto-comment on (the default), Precedent also comments on the work item.
4. **Ask Rovo.** Open Rovo Chat → *Precedent* agent: "Why is SSO Enterprise-only?", "Does PAY-1 conflict with anything?",
   "Supersede DEC-1: SSO is included in every plan, because our IdP costs dropped."
5. **Review inbox.** Pages written in prose produce *pending* decisions. Confirm or dismiss them in
   Decision Log → Review inbox.

A ready-made demo dataset (pages and work items) is in [docs/DEMO.md](docs/DEMO.md).

### Connect a coding agent (MCP, Preview)

1. A site admin enables external MCP access for Precedent: *Atlassian Administration → Apps → Sites → (site) →
   Connected apps → Precedent*.
2. Add the server to your agent. For Claude Code:
   ```bash
   claude mcp add --transport http precedent https://mcp.atlassian.com/forge/<appId>
   ```
   Then run `/mcp` in Claude Code to sign in. `<appId>` is the UUID at the end of `app.id` in `manifest.yml`. On
   Atlassian's consent page, pick the site where Precedent is installed. Tools: `search-decisions`, `get-decision`,
   `check-conflicts`, `log-decision`, `who-to-ask`. Non-production installs add an environment suffix, for example
   `check-conflicts_development`.
3. Optionally, copy [`agent-skills/precedent/SKILL.md`](agent-skills/precedent/SKILL.md) into your agent's skills folder so it
   checks precedent before implementing work.

---

## How it works

```
Confluence page / Jira comment ─► trigger ─► queue ─► extract (ADF decision items + Claude) ─► Forge SQL
Jira work item created/updated ─► trigger ─► queue ─► BM25 prefilter ─► Claude judge ─► cached findings ─► panel / comment
Rovo agent · Rovo skill · Rovo MCP ─► actions ─► same services
Teamwork Graph (as the user) ─► deciders' teams, page owners/contributors, goals of the work item
```

- **Forge modules:** `rovo:agent`, `rovo:skill`, `rovo:mcp`, `action` ×7, `llm`, `sql`, `trigger` ×4, `consumer`,
  `jira:issueContext` (always visible, with a conflict label), `jira:issuePanel`, `jira:globalPage`, `confluence:globalPage`, `confluence:contentBylineItem`.
- **LLM:** Forge LLMs (`@forge/llm`, Atlassian-hosted Claude) with forced tool calls for structured output.
- **Storage:** Forge SQL for decisions, checks, verdicts and links; KVS for settings and job markers.
- **Permissions:** UI and Rovo calls run as the user. Triggers and queue jobs run as the app.

Full design: [docs/SPEC.md](docs/SPEC.md).

## Development

```bash
npm install
npm test
```

```bash
forge login
forge register
forge deploy
forge install --demo-site
```

Use `forge tunnel` for live reload, and `forge logs` to see backend output.

## Privacy and license

Precedent stores data only in Atlassian's Forge storage for the site where it is installed. See [docs/PRIVACY.md](docs/PRIVACY.md). Code is MIT licensed ([LICENSE](LICENSE)).
