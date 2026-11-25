// Dynamic properties for the jira:issueContext module: the lozenge on the
// collapsed Precedent section ("2 conflicts", "No conflicts", "Checking").
// Jira calls this as the app whenever the work item view renders.
import { glanceStatus } from '../lib/findings.js';
import { glanceState } from '../services/conflicts.js';

export async function glanceProperties(payload) {
  const issueId = payload?.extension?.issue?.id;
  if (!issueId) return {};
  try {
    const status = glanceStatus(await glanceState(issueId));
    return status ? { status } : {};
  } catch (err) {
    console.warn('[precedent] glance status failed', issueId, err?.message);
    return {};
  }
}
