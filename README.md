# Precedent

**Decision memory for Jira and Confluence.** Precedent remembers what your team decided, and why, and warns you
when new work quietly contradicts it: in the Jira work item, in Rovo Chat, and in your coding agent over MCP.

Built on Atlassian Forge for Codegeist 2026 · Runs on Atlassian (no egress, no external API keys).

| | |
|---|---|
| **Capture** | Confluence `/decision` items are recorded automatically. Decisions implied in prose ("after discussion we agreed…") and in Jira comments go to a review inbox. Or tell the Rovo agent: "Log a decision…" |
| **Catch** | Every new or edited Jira work item is checked against all active decisions. The Precedent panel shows conflicts with evidence, the original rationale, and who to talk to (Teamwork Graph). |
| **Ask** | The **Precedent** Rovo agent answers "why do we…?" with citations, and supersedes decisions without losing history. |
| **Everywhere** | The same tools are served by a Rovo MCP server, so coding agents can check precedent before writing code. |

---

## For judges: try it in five minutes

1. **Install** with the **[Precedent installation link](https://developer.atlassian.com/console/install/bad607c8-ea50-40ea-a2b2-d3ef4bf15637?signature=AYABeFU%2FA%2BWjD5iHv7Ogg2UjjksAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBjh5itWh38UXIF%2BOL%2FJmEkwAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDG%2B3uUl36hQ4uxRqmgIBEIA7sTHruxS6oAsxc1mdMgAS3mbz0L62AmwVyNgGngUg1TwMTy5O6Xk2GR84XaqIbM7xl2GbufLi6jXCC%2FgAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgE3saMQAddh0p8EBVoSqSuNAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMW0biZKl0MZcR7A4lAgEQgDvG2v%2BFZmnugEfpBCsbKh7hT%2BgflOqjI6IZI%2BtuiBLueuzMgQui1rJjIktOOaeaqnGUMTv5Vf64o1L07gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAV6smvHTmM%2Bf3UqFv9bEHjwAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyuiFJB5ikGuaQyTaMCARCAOyw0i4rmboYYO%2B00gmG6Fn5ZHjBEu9kLAt0s7KXzETEETARJ%2Ff6WyTCHpWm8X%2FgMKm97jFLD%2BEtNXy0GAgAAAAAMAAAQAAAAAAAAAAAAAAAAAM8wI0iTlVfucrPpWJ65c3z%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJpG%2BQMfMxDIL2EaNEeC0vRopdwNgS5X49gMDst4Al5EYr7UDm6si5Kq%2FqrJlKwqs13EkWuOx4uO7h2sxArOfekAJg%3D&product=jira&product=confluence)** (also in the Devpost submission). Click
   **Get app**, pick your site, and tick **Confluence** in the install dialog (it isn't ticked by default), then click
   **Install**. Installing takes about a minute. Rovo must be enabled on the site to use the agent.
2. **Load sample data (fastest).** In Jira, open **Apps → Decision Log**. While the log is empty it offers
   **Load sample data** (it's also under the Settings tab). Pick a Jira space and a Confluence space and click the
   button. Precedent creates a page for a made-up company, Northwind Payments, with four decisions, and six work items.
   Within about a minute the decisions are in the log and the work items have been checked.
   **Remove sample data** deletes the sample work items and dismisses the sample decisions afterwards.
   *Or do it by hand:* in Confluence, create a page, type `/decision` and add: `SAML single sign-on is only
   available on the Enterprise plan, because SSO support costs us ~$40/seat/yr.` Publish it, and it appears in the
   Decision Log and in the page's **Decisions** byline.
3. **See the conflict.** Open the work item *"Add Google SSO to the Free plan to boost sign-up conversion"* (or create
   it). The **Precedent** section at the bottom of the work item's right-hand column shows a red *conflict* label.
   Expand it to see the decision, the evidence, the original rationale and who to talk to. With auto-comment on
   (the default), Precedent also comments on the work item.
4. **Ask Rovo.** Open Rovo Chat → *Precedent* agent: "Why is SSO Enterprise-only?", "Does PAY-1 conflict with anything?",
   "Supersede DEC-1: SSO is included in every plan, because our IdP costs dropped."
5. **Review inbox.** Decisions written as prose are captured as *pending*. The sample page's weekly release train is
   one. Confirm it in Decision Log → Review inbox, then open the *"Ship the invoices export on Friday evening"* work
   item and expand **Precedent**: it re-checks against the new decision and flags the Friday deploy.

The sample dataset is described in [docs/DEMO.md](docs/DEMO.md).

### Connect a coding agent (MCP, Preview)

1. A site admin enables external MCP access for Precedent: *Atlassian Administration → Apps → Sites → (site) →
   Connected apps → Precedent → View app details → Tools → Enable tools*.
2. Add the server to your coding agent as a remote MCP server (HTTP transport) with this URL:
   ```text
   https://mcp.atlassian.com/forge/<appId>
   ```
   Then sign in when your agent asks. `<appId>` is the UUID at the end of `app.id` in `manifest.yml`. On
   Atlassian's consent page, pick the site where Precedent is installed. Tools: `search-decisions`, `get-decision`,
   `check-conflicts`, `log-decision`, `who-to-ask`. Non-production installs add an environment suffix, for example
   `check-conflicts_development`.
3. Optionally, copy [`agent-skills/precedent/SKILL.md`](agent-skills/precedent/SKILL.md) into your agent's skills folder so it
   checks precedent before implementing work.

---

## How it works

```
Confluence page / Jira comment ─► trigger ─► queue ─► extract (ADF decision items + LLM) ─► Forge SQL
Jira work item created/updated ─► trigger ─► queue ─► BM25 prefilter ─► LLM judge ─► cached findings ─► panel / comment
Rovo agent · Rovo skill · Rovo MCP ─► actions ─► same services
Teamwork Graph (as the user) ─► deciders' teams, page owners/contributors, goals of the work item
```

- **Forge modules:** `rovo:agent`, `rovo:skill`, `rovo:mcp`, `action` ×7, `llm`, `sql`, `trigger` ×4, `consumer`,
  `jira:issueContext` (always visible, with a conflict label), `jira:issuePanel`, `jira:globalPage`, `confluence:globalPage`, `confluence:contentBylineItem`.
- **LLM:** Forge LLMs (`@forge/llm`, Atlassian-hosted models) with forced tool calls for structured output.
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

Releases go to production with `forge deploy -e production`. Sites installed from the installation link pick up the
new version automatically, unless it adds permissions; then a site admin approves the update.

Use `forge tunnel` for live reload, and `forge logs` to see backend output.

## Privacy and license

Precedent stores data only in Atlassian's Forge storage for the site where it is installed. See [docs/PRIVACY.md](docs/PRIVACY.md). Code is MIT licensed ([LICENSE](LICENSE)).
