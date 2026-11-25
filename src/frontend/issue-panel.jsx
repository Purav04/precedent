import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import { call, cardStyle, DecisionMeta, quoteStyle, RELATION, timeAgo, WhoToAsk } from './shared.jsx';

const POLL_MS = 3000;
const MAX_POLLS = 50;

function FindingCard({ finding, onVerdict, onPropose }) {
  const { decision, relation, verdict } = finding;
  const meta = RELATION[relation];
  const [busy, setBusy] = useState(null);

  const setVerdict = async (value) => {
    setBusy(value ?? 'undo');
    try {
      await onVerdict(finding.decisionId, value);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Box xcss={cardStyle(verdict?.verdict === 'acknowledged' ? 'neutral' : relation)}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center">
          <Lozenge appearance={meta.appearance} isBold={relation === 'conflicts'}>
            {meta.label}
          </Lozenge>
          {verdict?.verdict === 'acknowledged' ? <Lozenge appearance="success">Acknowledged</Lozenge> : null}
        </Inline>
        <Text weight="semibold">
          {finding.ref} · {decision.title}
        </Text>

        <Text>{finding.explanation}</Text>
        {finding.evidence ? (
          <Text size="small" color="color.text.subtle">
            In this work item: “{finding.evidence}”
          </Text>
        ) : null}

        <Box xcss={quoteStyle}>
          <Stack space="space.050">
            <Text size="small">{decision.statement}</Text>
            {decision.rationale ? (
              <Text size="small" color="color.text.subtle">
                Why: {decision.rationale}
              </Text>
            ) : null}
          </Stack>
        </Box>

        <DecisionMeta decision={decision} />

        {relation === 'conflicts' && verdict?.verdict !== 'acknowledged' ? <WhoToAsk decisionId={finding.decisionId} /> : null}

        {relation === 'conflicts' ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {verdict?.verdict === 'acknowledged' ? (
              <LoadingButton isLoading={busy === 'undo'} appearance="subtle" onClick={() => setVerdict(null)}>
                Undo
              </LoadingButton>
            ) : (
              <LoadingButton isLoading={busy === 'acknowledged'} onClick={() => setVerdict('acknowledged')}>
                Acknowledge
              </LoadingButton>
            )}
            <Button appearance="primary" onClick={() => onPropose(finding)}>
              Propose a change
            </Button>
            <LoadingButton isLoading={busy === 'not-relevant'} appearance="subtle" onClick={() => setVerdict('not-relevant')}>
              Not relevant
            </LoadingButton>
          </Inline>
        ) : null}
      </Stack>
    </Box>
  );
}

function ProposeModal({ finding, onClose, onDone }) {
  const [title, setTitle] = useState('');
  const [statement, setStatement] = useState('');
  const [rationale, setRationale] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const out = await call('issue.proposeChange', { decisionId: finding.decisionId, title, statement, rationale });
      onDone(out.proposal);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <ModalHeader>
        <ModalTitle>Propose a change to {finding.ref}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          <Text color="color.text.subtle">
            Current decision: {finding.decision.statement}
          </Text>
          <Stack space="space.050">
            <Label labelFor="new-title">New title</Label>
            <Textfield id="new-title" placeholder={finding.decision.title} onChange={(e) => setTitle(e.target.value)} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="new-statement">New decision</Label>
            <TextArea id="new-statement" placeholder="We will…" onChange={(e) => setStatement(e.target.value)} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="reason">Why it should change</Label>
            <TextArea id="reason" placeholder="What changed since the original decision?" onChange={(e) => setRationale(e.target.value)} />
          </Stack>
          <Text size="small" color="color.text.subtlest">
            The proposal goes to the Decision Log review inbox. {finding.ref} stays active until someone confirms the change.
          </Text>
          {error ? <SectionMessage appearance="error">{error}</SectionMessage> : null}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        <LoadingButton appearance="primary" isLoading={saving} isDisabled={statement.trim().length < 10 || rationale.trim().length < 5} onClick={submit}>
          Send for review
        </LoadingButton>
      </ModalFooter>
    </Modal>
  );
}

function Summary({ counts, checkedCount }) {
  if (!counts.conflicts && !counts.aligns && !counts.related) {
    return (
      <SectionMessage appearance="success" title="No conflicts">
        <Text>Checked against {checkedCount} active decisions. Nothing this work item contradicts.</Text>
      </SectionMessage>
    );
  }
  return (
    <Inline space="space.100" alignBlock="center" shouldWrap>
      {counts.conflicts ? (
        <Lozenge appearance="removed" isBold>
          {counts.conflicts} {counts.conflicts === 1 ? 'conflict' : 'conflicts'}
        </Lozenge>
      ) : (
        <Lozenge appearance="success">No conflicts</Lozenge>
      )}
      {counts.aligns ? <Lozenge appearance="success">{counts.aligns} aligned</Lozenge> : null}
      {counts.related ? <Lozenge>{counts.related} related</Lozenge> : null}
      <Text size="small" color="color.text.subtlest">
        of {checkedCount} active decisions
      </Text>
    </Inline>
  );
}

const App = () => {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [proposing, setProposing] = useState(null);
  const [proposed, setProposed] = useState(null);
  const [showHidden, setShowHidden] = useState(false);
  const polls = useRef(0);

  const load = useCallback(async (force = false) => {
    try {
      if (force) polls.current = 0;
      setError(null);
      const data = await call('issue.state', { force });
      setState(data);
    } catch (err) {
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  useEffect(() => {
    if (state?.status !== 'checking' || polls.current >= MAX_POLLS) return undefined;
    const timer = setTimeout(() => {
      polls.current += 1;
      load(false);
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [state, load]);

  const onVerdict = async (decisionId, verdict) => {
    await call('issue.verdict', { decisionId, verdict });
    setState((s) => ({
      ...s,
      result: {
        ...s.result,
        findings: s.result.findings.map((f) => (f.decisionId === decisionId ? { ...f, verdict: verdict ? { verdict } : null } : f)),
      },
    }));
  };

  if (error) {
    return (
      <SectionMessage appearance="error" title="Precedent could not check this work item">
        <Stack space="space.100">
          <Text>{error}</Text>
          <Button onClick={() => load(false)}>Try again</Button>
        </Stack>
      </SectionMessage>
    );
  }

  if (!state) {
    return (
      <Inline space="space.100" alignBlock="center">
        <Spinner size="small" />
        <Text color="color.text.subtle">Loading your decision log…</Text>
      </Inline>
    );
  }

  if (state.activeCount === 0) {
    return (
      <SectionMessage appearance="information" title="No decisions recorded yet">
        <Text>
          Precedent learns from Confluence pages that contain decisions (type /decision on a page), from comments that say
          what the team decided, and from decisions you log in Rovo Chat. Open the Decision Log app to get started.
        </Text>
      </SectionMessage>
    );
  }

  const result = state.result;
  const checking = state.status === 'checking';
  const findings = result?.findings ?? [];
  const visible = findings.filter((f) => f.verdict?.verdict !== 'not-relevant');
  const hidden = findings.length - visible.length;

  return (
    <Stack space="space.200">
      {checking ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text color="color.text.subtle">
            {result ? 'Re-checking against the latest decisions…' : `Checking against ${state.activeCount} active decisions…`}
          </Text>
        </Inline>
      ) : null}
      {!checking && polls.current >= MAX_POLLS ? (
        <SectionMessage appearance="warning">This check is taking longer than usual. Try again in a minute.</SectionMessage>
      ) : null}

      {result ? (
        <Stack space="space.150">
          {result.counts ? <Summary counts={result.counts} checkedCount={result.checkedCount} /> : null}
          {result.summary ? <Text color="color.text.subtle">{result.summary}</Text> : null}
          {proposed ? (
            <SectionMessage appearance="success" title={`Proposal ${proposed.ref} sent for review`}>
              <Text>It is waiting in the Decision Log review inbox.</Text>
            </SectionMessage>
          ) : null}
          {(showHidden ? findings : visible).map((f) => (
            <FindingCard key={f.decisionId} finding={f} onVerdict={onVerdict} onPropose={setProposing} />
          ))}
          {hidden ? (
            <Button appearance="subtle" onClick={() => setShowHidden(!showHidden)}>
              {showHidden ? 'Hide not relevant' : `Show ${hidden} marked not relevant`}
            </Button>
          ) : null}
        </Stack>
      ) : null}

      {!checking ? (
        <Inline spread="space-between" alignBlock="center">
          <Text size="small" color="color.text.subtlest">
            {result?.checkedAt ? `Checked ${timeAgo(result.checkedAt)}` : ''}
          </Text>
          <Button appearance="subtle" onClick={() => load(true)}>
            Re-check
          </Button>
        </Inline>
      ) : null}

      <ModalTransition>
        {proposing ? (
          <ProposeModal
            finding={proposing}
            onClose={() => setProposing(null)}
            onDone={(proposal) => {
              setProposing(null);
              setProposed(proposal);
            }}
          />
        ) : null}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
