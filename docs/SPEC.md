# Precedent — product spec

> Decision memory for Jira and Confluence. Precedent remembers what your team decided, and why,
> and warns you when new work quietly contradicts it.

Codegeist 2026 · Category: **Apps for Software Teams** · Bonus entries: **Rovo agent** (primary),
**Rovo MCP**, **Teamwork Graph** · Deadline: **Tue 22 Dec 2026, 12:00 PM PT** (target: submit 21 Dec)

---

## 1. The problem

Teams make hundreds of decisions a year: "SSO is an Enterprise-only feature", "we don't store card
numbers, Stripe does", "all new services use Postgres". Those decisions live in a Confluence page,
a Jira comment, or a meeting note. Six months later:

- A PM files a ticket that undoes one, and nobody notices until review, or production.
- A new engineer asks "why do we do it this way?" and nobody remembers.
- The same debate gets re-run in three meetings because nobody can find the original.

The cost is rework, incidents, and meetings. Atlassian's own pitch for Teamwork Graph is knowing
"what's already been decided". Precedent turns that into something you can act on.

**Who it's for:** engineering leads, architects, and product managers on teams of 20 to 500 people
who write their decisions down somewhere but never see them again.

## 2. What it does (the demo in one breath)

1. **Capture.** Publish a Confluence page. Precedent reads it, records the native `/decision`
   items right away, and uses the model to find implied decisions ("after discussion we agreed…").
   Those go to a review inbox. You can also log a decision by chatting with the Rovo agent.
2. **Catch.** Create a Jira work item. Precedent checks it against every active decision and opens
   a panel: **"Conflicts with DEC-12: SSO is Enterprise-only (decided 3 Aug by the platform lead)."**
   The panel quotes the rationale, links the source, and names who to talk to, using Teamwork Graph
   (the decider, their team, the page owners) and the goal the work item rolls up to. Optionally it
   leaves a comment on the work item.
3. **Ask.** In Rovo Chat: "Why is SSO Enterprise-only?" The answer is cited from the decision log.
   "Supersede DEC-12: SSO is now in every plan, because…" keeps the history intact.
4. **Everywhere.** The same tools are served over Rovo MCP, so Claude Code or Cursor can call
   `check-conflicts` before writing the code. Decisions reach the IDE.

## 3. Scope

### P0 (must ship)
| Area | Feature |
|---|---|
| Capture | Confluence page created/updated trigger → native decision items auto-captured (status `active`) and LLM-extracted implied decisions (status `pending`) |
| Capture | Rovo action `log-decision` |
| Store | Forge SQL decision registry: statement, rationale, alternatives, tags, decided by/at, source + quote, lineage (supersedes) |
| Catch | Jira work item created/updated trigger → conflict check, cached |
| Catch | Jira work item section (`jira:issueContext`, always visible, with a conflict label while collapsed; also as an opt-in `jira:issuePanel`): conflicts / aligned / related, with evidence, source, decider, Teamwork Graph "who to ask", acknowledge / not relevant, re-check |
| Ask | Rovo agent "Precedent" with actions: `search-decisions`, `get-decision`, `check-conflicts`, `log-decision`, `supersede-decision`, `who-to-ask`, `scan-page` |
| Browse | Decision Log global page (Jira and Confluence): searchable table, detail view with lineage, review inbox for pending decisions |
| MCP | `rovo:mcp` exposing the read tools, plus `log-decision`; open-source `SKILL.md` for third-party agents |

### P1 (should ship)
- Confluence byline item: "Decisions (3)" on any page, with "Scan this page".
- Auto-comment on a work item when a new conflict is found (setting, on by default).
- Settings: watched spaces, auto-comment toggle, auto-confirm native decisions.
- **"Load sample data"** button: creates a demo Confluence page and Jira work items on the judge's
  site so they can see a conflict within two minutes of installing. *(Built: Decision Log empty state and Settings,
  with "Remove sample data". Needs `write:page:confluence`; without Confluence it logs the decisions directly.)*
- `rovo:skill` "decision-review": how to review a proposal against precedent.
- Jira comment trigger: capture "we decided…" from comments into the review inbox.

### P2 (if time)
- Teamwork Graph connector that writes decisions back into the graph as `atlassian:document`
  objects, so Rovo Search finds them. (Connectors need an admin to connect them, so this stays
  optional and is never on the judge's critical path.)
- Decision health chart: decisions by status and age, most-contradicted decisions.
- Bitbucket PR check.

### Out of scope
External LLM keys, any egress (the app stays **Runs on Atlassian**), multi-site.

## 4. Architecture

```
Confluence page event ─┐                              ┌─ Jira issue panel (UI Kit)
Jira issue event ──────┼─► trigger ─► Queue ─► consumer│  Decision Log page (UI Kit)
Jira comment event ────┘              (async, 5 min)  │  Confluence byline (UI Kit)
                                         │            │        │ resolvers
                                         ▼            ▼        ▼
                             ┌──────────── engine ─────────────────┐
                             │ adf.js       ADF → text + decision items
                             │ extract.js   LLM: page → decisions   │
                             │ retrieve.js  BM25 prefilter (pure)   │
                             │ conflicts.js LLM: work item × decisions → findings
                             └─────────────────┬───────────────────┘
                                               │
             Forge SQL (decisions, checks, verdicts, links)   KVS (settings)
             @forge/llm (Claude, Atlassian-hosted)            Teamwork Graph API (asUser)
                                               ▲
Rovo agent + actions ──────────────────────────┤
Rovo MCP server (same actions) ────────────────┘
```

- **One installation, two products.** `app.compatibility`: Jira required, Confluence optional. The
  installation ID, and so the storage, is shared.
- **LLM:** `@forge/llm` `chat()` with a forced tool call for structured output. Haiku for cheap
  triage, Sonnet for judgments. No API key for judges. Token usage is billed to the developer.
- **Conflict check:** (1) load active decisions; (2) if there are more than 40, BM25 prefilter to
  the top 40; (3) one LLM call classifies each candidate as `conflicts` / `aligns` / `related` with
  confidence, explanation, and evidence quotes. Results are cached by work item content hash plus
  corpus version.
- **Capture:** native ADF `decisionItem` nodes with `state: DECIDED` are trusted, with confidence 1.0.
  The LLM enriches them (rationale, tags) and proposes implied decisions. Implied ones need human
  confirmation. Deduped by fingerprint per source.
- **Teamwork Graph (read):** `atlassianUserInTeams`, `confluencePageOwners`,
  `confluencePageContributors`, `jiraWorkItemGoals`. Failures degrade to "no graph context". They
  never break the panel.
- **Permissions:** UI resolvers and Teamwork Graph run `asUser()`, so people only see what they can
  see. Triggers run `asApp()`.

## 5. Data model (Forge SQL)

- `decisions`: `id`, `seq` (shown as DEC-n), `title`, `statement`, `rationale`, `alternatives` (JSON),
  `tags` (JSON), `status` (`pending|active|superseded|reversed|dismissed`), `origin`
  (`confluence-decision|ai-extracted|manual`), `confidence`, `decided_by` (JSON), `decided_at`,
  `source_type`, `source_id`, `source_url`, `source_title`, `source_quote`, `fingerprint`,
  `supersedes_id`, `superseded_by_id`, `created_by`, `created_at`, `updated_at`
- `checks`: `subject_key` (for example `jira:10042`), `content_hash`, `corpus_version`, `result` (JSON),
  `notified` (JSON), `checked_at`
- `verdicts`: `subject_key`, `decision_id`, `verdict` (`acknowledged|not-relevant`), `account_id`,
  `created_at`
- `decision_links`: `decision_id`, `target_type`, `target_id`, `target_key`, `relation`, `created_at`

## 6. Judging criteria → what we show

| Criterion | How Precedent earns it |
|---|---|
| Technological implementation | Real pipeline: event triggers, async queue, SQL, two-stage retrieval and LLM judging, Teamwork Graph, Rovo agent, MCP. Works on any page or work item, not a canned path |
| Design | Native UI Kit look; one coherent loop (capture → catch → ask); human-in-the-loop inbox; clear empty and error states |
| Potential impact | A specific audience and a measurable cost (rework, re-litigated decisions); a demo scenario everyone recognises |
| Innovation | Contradiction detection, not search: precedent is pushed to you at the moment work starts, including in the IDE over MCP |
| Presentation | A 4-minute video with one storyline (SSO decision → conflicting ticket → Rovo → Claude Code) |

## 7. Risks and spikes (do first, on the dev site)

1. `@forge/llm` on a developer site and through an installation link: availability and billing.
2. Forge SQL migrations on install; latency of the first query.
3. Rovo action handler signature (`payload.context` vs. a second argument). The code handles both.
4. Teamwork Graph curated queries returning data on a demo site (seeded data may have no teams or
   goals). Degrade gracefully, and seed a team and goal for the demo.
5. Cross-product calls: a Jira-required app reading Confluence pages through `requestConfluence`.
6. Trigger delivery latency (up to about 3 minutes). The panel runs the check on demand if no cached
   result exists.

**Spike results (2026-11-24, dev site, version 2.1.x):**

1. Forge LLM works on the dev site. Extraction runs in about 5–20 s per page and a conflict check in about 3–5 s per work item.
2. SQL migrations run on first use, with no install-time errors.
3. Rovo actions receive work-item context. CREATE and UPDATE actions show Rovo's own "Please review" confirmation.
4. Teamwork Graph needs a named operation shaped `company_operation` (we use `precedent_*`); anonymous queries are
   rejected. With that fixed, it returns page owners and the user's teams on the demo site.
5. The app user had **no access to existing Confluence spaces** (404 on the page, empty search). Fix: offline
   impersonation (`allowImpersonation: true` on the Confluence read scopes). Page reads fall back to the editor, or to
   the user who asked for the scan.
6. Jira triggers arrive within about 10 s. Confluence triggers were slower, and duplicate scans of one page raced and
   created duplicates. Fix: a per-page KVS lock, a skip when the page version is unchanged, and fuzzy dedupe
   (fingerprint, quote containment, or Jaccard ≥ 0.6).
7. Rovo MCP works from an external client (version 2.9.0). A site admin turns on *Admin → Apps → Sites → (site) →
   Connected apps → Precedent → Tools → Expose tools to MCP-compatible apps*. The client signs in with OAuth 2.1
   (dynamic client registration, PKCE) and picks the site on Atlassian's consent page. Tools are listed by action key
   with an environment suffix outside production (`check-conflicts_development`). GET actions are marked
   `readOnlyHint`. Calls take 0.4–3 s, or about 5 s when the LLM judges. The test turned up four output bugs, all
   fixed:
   - Work-item links used the API gateway host (`api.atlassian.com/browse/…`). Links now use the site URL from
     `serverInfo`, and stored gateway links are rewritten when read.
   - `decidedBy` returned raw account ids. Names are now resolved with `/user/bulk`.
   - Keyword search was SQL `LIKE`, so "databases" missed a "datastore" decision. It is now BM25 with a corrected
     stemmer and a small synonym list.
   - An empty check summary now falls back to a generated one.
8. From 2027-01-05, apps with `rovo:mcp` or `rovo:skill` must define `app.rovo` (tag ≤ 8 chars, description ≤ 100,
   keywords ≤ 50 chars in total). It is added.

## 8. Timeline

| Dates | Milestone |
|---|---|
| Nov 19–25 | Environment, deploy the skeleton, spike risks 1–6, seed demo data |
| Nov 26–Dec 6 | P0 end to end |
| Dec 7–13 | P1, polish, empty and error states, cost tuning |
| Dec 14–17 | Clean-site install test, README and judge instructions, optional Marketplace submission |
| Dec 18–21 | Video, Devpost write-up, submit on **21 Dec** |
