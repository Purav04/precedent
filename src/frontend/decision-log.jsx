import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  Heading,
  Inline,
  Label,
  Link,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  Pressable,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  TextArea,
  Textfield,
  Toggle,
  useProductContext,
  xcss,
} from '@forge/react';
import {
  call,
  cardStyle,
  DecisionMeta,
  ORIGIN_LABEL,
  quoteStyle,
  RELATION,
  StatusLozenge,
  tileStyle,
  timeAgo,
  useRemote,
  WhoToAsk,
} from './shared.jsx';

const titleLinkStyle = xcss({
  padding: 'space.0',
  backgroundColor: 'color.background.neutral.subtle',
  color: 'color.link',
  fontWeight: 'font.weight.medium',
  textAlign: 'left',
  ':hover': { textDecoration: 'underline' },
});

const noWrapStyle = xcss({ whiteSpace: 'nowrap' });

const STATUS_OPTIONS = [
  { label: 'Active', value: 'active' },
  { label: 'Pending review', value: 'pending' },
  { label: 'Superseded', value: 'superseded' },
  { label: 'All', value: 'all' },
];

// ---------------------------------------------------------------------------
// Detail modal
// ---------------------------------------------------------------------------

function DecisionDetail({ id, onClose, onChanged }) {
  const { loading, data, error, reload } = useRemote('log.detail', { id }, [id]);
  const [superseding, setSuperseding] = useState(false);
  const [statement, setStatement] = useState('');
  const [rationale, setRationale] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [dismissing, setDismissing] = useState(false);

  const dismiss = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await call('log.dismiss', { id });
      setDismissing(false);
      onChanged();
      reload();
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const supersede = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await call('log.supersede', { id, statement, rationale });
      setSuperseding(false);
      onChanged();
      reload();
    } catch (err) {
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const d = data?.decision;
  return (
    <Modal onClose={onClose} width="large">
      <ModalHeader>
        <ModalTitle>{d ? `${d.ref} · ${d.title}` : 'Decision'}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {loading ? <Spinner /> : null}
        {error ? <SectionMessage appearance="error">{error}</SectionMessage> : null}
        {d ? (
          <Stack space="space.200">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <StatusLozenge status={d.status} />
              <Lozenge appearance="new">{ORIGIN_LABEL[d.origin] ?? d.origin}</Lozenge>
              {d.tags?.length ? (
                <TagGroup>
                  {d.tags.map((t) => (
                    <Tag key={t} text={t} />
                  ))}
                </TagGroup>
              ) : null}
            </Inline>
            <Text size="large">{d.statement}</Text>
            {d.rationale ? (
              <Stack space="space.050">
                <Text weight="semibold">Why</Text>
                <Text>{d.rationale}</Text>
              </Stack>
            ) : null}
            {d.alternatives?.length ? (
              <Stack space="space.050">
                <Text weight="semibold">Rejected alternatives</Text>
                {d.alternatives.map((a) => (
                  <Text key={a}>• {a}</Text>
                ))}
              </Stack>
            ) : null}
            {d.source?.quote && d.source.quote !== d.statement ? (
              <Box xcss={quoteStyle}>
                <Text size="small" color="color.text.subtle">
                  “{d.source.quote}”
                </Text>
              </Box>
            ) : null}
            <DecisionMeta decision={d} />

            {data.lineage?.length > 1 ? (
              <Stack space="space.050">
                <Text weight="semibold">History</Text>
                {data.lineage.map((step) => (
                  <Inline key={step.id} space="space.100" alignBlock="center">
                    <StatusLozenge status={step.status} />
                    <Text weight={step.id === d.id ? 'bold' : 'regular'}>
                      {step.ref} · {step.title}
                    </Text>
                    <Text size="small" color="color.text.subtlest">{step.decidedAt}</Text>
                  </Inline>
                ))}
              </Stack>
            ) : null}

            {data.links?.length ? (
              <Stack space="space.050">
                <Text weight="semibold">Work items checked against it</Text>
                {data.links.map((l) => (
                  <Inline key={`${l.type}:${l.id}`} space="space.100" alignBlock="center">
                    <Lozenge appearance={RELATION[l.relation]?.appearance ?? 'default'}>{RELATION[l.relation]?.label ?? l.relation}</Lozenge>
                    {l.url ? (
                      <Link href={l.url} openNewTab>
                        {l.key ?? l.id}
                      </Link>
                    ) : (
                      <Text>{l.key ?? l.id}</Text>
                    )}
                  </Inline>
                ))}
              </Stack>
            ) : null}

            <WhoToAsk decisionId={d.id} />

            {superseding ? (
              <Box xcss={cardStyle()}>
                <Stack space="space.100">
                  <Label labelFor="sup-statement">New decision</Label>
                  <TextArea id="sup-statement" onChange={(e) => setStatement(e.target.value)} />
                  <Label labelFor="sup-reason">Why it changed</Label>
                  <TextArea id="sup-reason" onChange={(e) => setRationale(e.target.value)} />
                  {saveError ? <SectionMessage appearance="error">{saveError}</SectionMessage> : null}
                  <ButtonGroup>
                    <LoadingButton appearance="primary" isLoading={saving} isDisabled={statement.trim().length < 10} onClick={supersede}>
                      Supersede {d.ref}
                    </LoadingButton>
                    <Button appearance="subtle" onClick={() => setSuperseding(false)}>
                      Cancel
                    </Button>
                  </ButtonGroup>
                </Stack>
              </Box>
            ) : null}

            {dismissing ? (
              <SectionMessage appearance="warning" title={`Dismiss ${d.ref}?`}>
                <Stack space="space.100">
                  <Text>
                    Use this for something that was never really a decision, or was captured by mistake. Precedent stops checking
                    work against it and won't capture it again. To record that the team changed its mind, supersede it instead.
                  </Text>
                  {saveError ? <Text color="color.text.danger">{saveError}</Text> : null}
                  <ButtonGroup>
                    <LoadingButton appearance="danger" isLoading={saving} onClick={dismiss}>
                      Dismiss {d.ref}
                    </LoadingButton>
                    <Button appearance="subtle" onClick={() => setDismissing(false)}>
                      Cancel
                    </Button>
                  </ButtonGroup>
                </Stack>
              </SectionMessage>
            ) : null}
          </Stack>
        ) : null}
      </ModalBody>
      <ModalFooter>
        {d?.status === 'active' && !superseding && !dismissing ? (
          <>
            <Button appearance="subtle" onClick={() => setDismissing(true)}>
              Dismiss…
            </Button>
            <Button onClick={() => setSuperseding(true)}>Supersede…</Button>
          </>
        ) : null}
        <Button appearance="primary" onClick={onClose}>
          Close
        </Button>
      </ModalFooter>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Log a decision
// ---------------------------------------------------------------------------

function LogDecisionModal({ onClose, onCreated }) {
  const [form, setForm] = useState({ title: '', statement: '', rationale: '', alternatives: '', tags: '', sourceUrl: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const created = await call('log.create', form);
      onCreated(created);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <ModalHeader>
        <ModalTitle>Log a decision</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          <Stack space="space.050">
            <Label labelFor="title">Title</Label>
            <Textfield id="title" placeholder="SSO is Enterprise-only" onChange={set('title')} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="statement">Decision</Label>
            <TextArea id="statement" placeholder="We will offer SAML SSO only on the Enterprise plan." onChange={set('statement')} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="rationale">Why</Label>
            <TextArea id="rationale" onChange={set('rationale')} />
          </Stack>
          <Stack space="space.050">
            <Label labelFor="alternatives">Rejected alternatives (separate with semicolons)</Label>
            <Textfield id="alternatives" onChange={set('alternatives')} />
          </Stack>
          <Inline space="space.150" grow="fill">
            <Stack space="space.050" grow="fill">
              <Label labelFor="tags">Tags</Label>
              <Textfield id="tags" placeholder="auth, pricing" onChange={set('tags')} />
            </Stack>
            <Stack space="space.050" grow="fill">
              <Label labelFor="source">Source link</Label>
              <Textfield id="source" placeholder="https://…" onChange={set('sourceUrl')} />
            </Stack>
          </Inline>
          {error ? <SectionMessage appearance="error">{error}</SectionMessage> : null}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        <LoadingButton appearance="primary" isLoading={saving} isDisabled={!form.title.trim() || form.statement.trim().length < 10} onClick={submit}>
          Log decision
        </LoadingButton>
      </ModalFooter>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

function DecisionsTab({ onOpen, refreshKey, onLog, onChanged }) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState(STATUS_OPTIONS[0]);
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 350);
    return () => clearTimeout(t);
  }, [query]);
  useEffect(() => setPage(1), [debounced, status]);

  const { loading, data, error } = useRemote(
    'log.list',
    { query: debounced, status: status.value, offset: (page - 1) * 20 },
    [debounced, status.value, page, refreshKey],
  );

  // Shown while the log is empty, and kept after loading so its links stay visible.
  const [showSample, setShowSample] = useState(false);
  useEffect(() => {
    if (!loading && data?.total === 0 && !debounced && status.value === 'active') setShowSample(true);
  }, [loading, data, debounced, status.value]);

  const rows = (data?.decisions ?? []).map((d) => ({
    key: d.id,
    cells: [
      { key: 'ref', content: <Box xcss={noWrapStyle}><Text weight="semibold">{d.ref}</Text></Box> },
      {
        key: 'decision',
        content: (
          <Stack space="space.025">
            <Pressable xcss={titleLinkStyle} onClick={() => onOpen(d.id)}>
              {d.title}
            </Pressable>
            <Text size="small" color="color.text.subtle" maxLines={2}>
              {d.statement}
            </Text>
          </Stack>
        ),
      },
      { key: 'status', content: <StatusLozenge status={d.status} /> },
      { key: 'decided', content: <Box xcss={noWrapStyle}><Text size="small">{d.decidedAt || '—'}</Text></Box> },
      {
        key: 'source',
        content: d.source?.url ? (
          <Link href={d.source.url} openNewTab>
            {d.source.title || 'Source'}
          </Link>
        ) : (
          <Text size="small" color="color.text.subtlest">{d.source?.title ?? '—'}</Text>
        ),
      },
    ],
  }));

  return (
    <Stack space="space.200">
      <Inline space="space.150" alignBlock="end" spread="space-between">
        <Inline space="space.150" alignBlock="end">
          <Box xcss={{ width: '320px' }}>
            <Textfield placeholder="Search decisions, e.g. “SSO” or “postgres”" onChange={(e) => setQuery(e.target.value)} />
          </Box>
          <Box xcss={{ width: '200px' }}>
            <Select options={STATUS_OPTIONS} value={status} onChange={(opt) => setStatus(opt ?? STATUS_OPTIONS[0])} />
          </Box>
        </Inline>
        <Button appearance="primary" onClick={onLog}>
          Log decision
        </Button>
      </Inline>
      {error ? <SectionMessage appearance="error">{error}</SectionMessage> : null}
      {showSample ? (
        <Box xcss={cardStyle('neutral')}>
          <SampleData onLoaded={onChanged} />
        </Box>
      ) : null}
      <DynamicTable
        head={{
          cells: [
            { key: 'ref', content: 'ID', width: 9 },
            { key: 'decision', content: 'Decision', width: 49 },
            { key: 'status', content: 'Status', width: 11 },
            { key: 'decided', content: 'Decided', width: 13 },
            { key: 'source', content: 'Source', width: 18 },
          ],
        }}
        rows={rows}
        isLoading={loading}
        emptyView={
          <Text color="color.text.subtle">
            {debounced ? 'No decisions match that search.' : 'No decisions yet. Add /decision items to a Confluence page, or log one here or in Rovo Chat.'}
          </Text>
        }
      />
      {data?.total > 20 ? (
        <Inline space="space.100" alignBlock="center">
          <Button isDisabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <Text size="small">
            Page {page} of {Math.ceil(data.total / 20)}
          </Text>
          <Button isDisabled={page * 20 >= data.total} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </Inline>
      ) : null}
    </Stack>
  );
}

function InboxCard({ decision, onDone }) {
  const [title, setTitle] = useState(decision.title);
  const [statement, setStatement] = useState(decision.statement);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const act = async (kind) => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'confirm') await call('log.confirm', { id: decision.id, edits: { title, statement } });
      else await call('log.dismiss', { id: decision.id });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(null);
    }
  };

  return (
    <Box xcss={cardStyle()}>
      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            <Text weight="semibold">{decision.ref}</Text>
            <Lozenge appearance="new">{decision.supersedesId ? 'Proposed change' : ORIGIN_LABEL[decision.origin] ?? decision.origin}</Lozenge>
          </Inline>
          {decision.confidence !== null && decision.origin === 'ai-extracted' ? (
            <Lozenge appearance={decision.confidence >= 0.8 ? 'success' : 'moved'}>
              {Math.round(decision.confidence * 100)}% confident
            </Lozenge>
          ) : null}
        </Inline>
        {decision.replaces ? (
          <Box xcss={quoteStyle}>
            <Text size="small" color="color.text.subtle">
              Replaces {decision.replaces.ref}: {decision.replaces.statement || decision.replaces.title}
            </Text>
          </Box>
        ) : null}
        <Textfield defaultValue={decision.title} onChange={(e) => setTitle(e.target.value)} />
        <TextArea defaultValue={decision.statement} onChange={(e) => setStatement(e.target.value)} />
        {decision.rationale ? (
          <Text size="small" color="color.text.subtle">
            Why: {decision.rationale}
          </Text>
        ) : null}
        {decision.source?.quote && decision.source.quote !== decision.statement ? (
          <Box xcss={quoteStyle}>
            <Text size="small" color="color.text.subtle">
              “{decision.source.quote}”
            </Text>
          </Box>
        ) : null}
        <DecisionMeta decision={decision} verb={decision.supersedesId ? 'Proposed' : 'Decided'} />
        {error ? <SectionMessage appearance="error">{error}</SectionMessage> : null}
        <Inline space="space.100" alignBlock="center">
          <LoadingButton appearance="primary" isLoading={busy === 'confirm'} onClick={() => act('confirm')}>
            {decision.supersedesId ? 'Approve change' : 'Confirm'}
          </LoadingButton>
          <LoadingButton appearance="subtle" isLoading={busy === 'dismiss'} onClick={() => act('dismiss')}>
            {decision.supersedesId ? 'Reject' : 'Not a decision'}
          </LoadingButton>
        </Inline>
      </Stack>
    </Box>
  );
}

function InboxTab({ refreshKey, onChanged }) {
  const { loading, data, error, reload } = useRemote('log.list', { status: 'pending' }, [refreshKey]);
  if (loading && !data) return <Spinner />;
  if (error) return <SectionMessage appearance="error">{error}</SectionMessage>;
  const list = data?.decisions ?? [];
  if (!list.length) {
    return (
      <SectionMessage appearance="success" title="Inbox zero">
        <Text>
          Decisions that Precedent finds in prose, from comments, and changes proposed from Jira land here for a person to
          confirm.
        </Text>
      </SectionMessage>
    );
  }
  return (
    <Stack space="space.200">
      <Text color="color.text.subtle">
        Precedent found these in your pages and comments, or someone proposed them from a work item. Confirm the real ones so
        they start protecting new work.
      </Text>
      {list.map((d) => (
        <InboxCard
          key={d.id}
          decision={d}
          onDone={() => {
            reload();
            onChanged();
          }}
        />
      ))}
    </Stack>
  );
}

function InsightsTab({ refreshKey }) {
  const { loading, data, error } = useRemote('log.stats', {}, [refreshKey]);
  if (loading && !data) return <Spinner />;
  if (error) return <SectionMessage appearance="error">{error}</SectionMessage>;
  const c = data.counts;
  const tiles = [
    ['Active decisions', c.active],
    ['Waiting for review', c.pending],
    ['Superseded', c.superseded],
    ['Work items checked', data.checkedWorkItems],
    ['Work items with conflicts', data.workItemsWithConflicts],
  ];
  return (
    <Stack space="space.300">
      <Inline space="space.150" shouldWrap>
        {tiles.map(([label, value]) => (
          <Box key={label} xcss={tileStyle}>
            <Stack space="space.050">
              <Heading size="large">{String(value ?? 0)}</Heading>
              <Text size="small" color="color.text.subtle">{label}</Text>
            </Stack>
          </Box>
        ))}
      </Inline>
      <Stack space="space.100">
        <Heading size="small">Most contradicted decisions</Heading>
        {data.mostContradicted.length ? (
          data.mostContradicted.map((d) => (
            <Inline key={d.id} space="space.100" alignBlock="center">
              <Badge appearance="removed">{d.count}</Badge>
              <Text>
                {d.ref} · {d.title}
              </Text>
            </Inline>
          ))
        ) : (
          <Text color="color.text.subtle">No conflicts found yet.</Text>
        )}
        <Text size="small" color="color.text.subtlest">
          A decision that keeps getting contradicted is either not known widely enough, or due for a rethink.
        </Text>
      </Stack>
    </Stack>
  );
}

function ScanPage() {
  const [page, setPage] = useState('');
  const [pageId, setPageId] = useState(null);
  const [scanId, setScanId] = useState(0);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const polls = useRef(0);

  const start = async () => {
    setError(null);
    setStatus(null);
    try {
      const out = await call('scan.request', { page });
      polls.current = 0;
      setPageId(out.pageId);
      setScanId((n) => n + 1);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    if (!pageId) return undefined;
    let cancelled = false;
    const tick = async () => {
      try {
        const s = await call('scan.status', { pageId });
        if (cancelled) return;
        setStatus(s);
        polls.current += 1;
        if (s.job?.status === 'running' && polls.current < 40) setTimeout(tick, 3000);
      } catch (err) {
        if (!cancelled) setError(err.message);
      }
    };
    tick();
    return () => {
      cancelled = true;
    };
  }, [pageId, scanId]);

  const running = status?.job?.status === 'running' || (pageId && !status);
  return (
    <Stack space="space.100">
      <Heading size="small">Capture decisions from a page</Heading>
      <Text size="small" color="color.text.subtle">
        New and edited pages are captured automatically. Use this for pages written before Precedent was installed.
      </Text>
      <Inline space="space.100" alignBlock="center">
        <Box xcss={{ width: '420px' }}>
          <Textfield placeholder="Confluence page URL or id" onChange={(e) => setPage(e.target.value)} />
        </Box>
        <LoadingButton isLoading={Boolean(running)} isDisabled={!page.trim()} onClick={start}>
          Capture
        </LoadingButton>
      </Inline>
      {error ? <SectionMessage appearance="error">{error}</SectionMessage> : null}
      {running ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text size="small" color="color.text.subtle">Reading the page and looking for decisions. This usually takes under a minute.</Text>
        </Inline>
      ) : null}
      {status?.job?.status === 'done' ? (
        <SectionMessage appearance="success">
          Captured {status.job.created} new decision(s){status.job.skipped ? `, ${status.job.skipped} already known` : ''}. This page now has{' '}
          {status.decisions.length} decision(s) in the log.
        </SectionMessage>
      ) : null}
      {status?.job?.status === 'error' ? <SectionMessage appearance="error">{status.job.error}</SectionMessage> : null}
    </Stack>
  );
}

const SAMPLE_PROGRESS = {
  creating: 'Creating the sample page and work items…',
  capturing: 'Reading the sample page for decisions. This usually takes under a minute.',
  checking: 'Checking the work items against the new decisions…',
};
const NO_PAGE = { label: 'No page: add the decisions directly', value: '' };

function SampleData({ onLoaded }) {
  const { loading, data, error: loadError } = useRemote('sample.options', {}, []);
  const [project, setProject] = useState(null);
  const [space, setSpace] = useState(null);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState(null);
  const [runId, setRunId] = useState(0);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removed, setRemoved] = useState(null);
  const polls = useRef(0);
  const loadedRef = useRef(onLoaded);
  loadedRef.current = onLoaded;

  const projectOptions = (data?.projects ?? []).map((p) => ({ label: `${p.name} (${p.key})`, value: p.key }));
  const spaceOptions = [...(data?.spaces ?? []).map((sp) => ({ label: `${sp.name} (${sp.key})`, value: sp.id })), NO_PAGE];

  useEffect(() => {
    if (!data) return;
    setStatus({ job: data.job, last: data.last });
    setProject((p) => p ?? projectOptions[0] ?? null);
    setSpace((sp) => sp ?? spaceOptions[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const phase = status?.job?.status;
  const active = Boolean(SAMPLE_PROGRESS[phase]) && Date.now() - (status?.job?.at ?? 0) < 5 * 60 * 1000;

  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(async () => {
      polls.current += 1;
      if (polls.current > 80) return;
      try {
        const next = await call('sample.status');
        setStatus(next);
        // Decisions are in once capture finishes; refresh again when the checks are queued.
        if (['checking', 'done'].includes(next.job?.status) && next.job?.status !== status?.job?.status) loadedRef.current?.();
      } catch (err) {
        setError(err.message);
      }
    }, 3000);
    return () => clearTimeout(timer);
  }, [status, active, runId]);

  const remove = async () => {
    setError(null);
    setRemoving(true);
    try {
      const out = await call('sample.remove');
      setRemoved(out);
      setConfirmRemove(false);
      setStatus((st) => ({ job: { status: 'removed', at: Date.now() }, last: out.kept.length ? st?.last : null }));
      loadedRef.current?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setRemoving(false);
    }
  };

  const start = async () => {
    setError(null);
    setRemoved(null);
    polls.current = 0;
    try {
      const last = await call('sample.load', { projectKey: project?.value, spaceId: space?.value || null });
      setStatus({ job: { status: space?.value ? 'capturing' : 'checking', at: Date.now() }, last });
      setRunId((n) => n + 1);
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) return <Spinner size="small" />;
  if (loadError) return <SectionMessage appearance="error">{loadError}</SectionMessage>;

  const last = status?.last;
  const firstConflict = last?.issues?.[0];
  return (
    <Stack space="space.150">
      <Stack space="space.050">
        <Heading size="small">Sample data</Heading>
        <Text size="small" color="color.text.subtle">
          Try Precedent with a made-up company, Northwind Payments. This creates one Confluence page with four decisions
          (plus one written as prose, for the review inbox) and six Jira work items. Three contradict a decision straight
          away, and a fourth does once you confirm the decision waiting in the review inbox.
        </Text>
      </Stack>
      {projectOptions.length ? (
        <Inline space="space.150" alignBlock="end" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="sample-project">Jira space for the work items</Label>
            <Box xcss={{ width: '280px' }}>
              <Select inputId="sample-project" options={projectOptions} value={project} onChange={setProject} />
            </Box>
          </Stack>
          <Stack space="space.050">
            <Label labelFor="sample-space">Confluence space for the page</Label>
            <Box xcss={{ width: '280px' }}>
              <Select inputId="sample-space" options={spaceOptions} value={space} onChange={(opt) => setSpace(opt ?? NO_PAGE)} />
            </Box>
          </Stack>
          <LoadingButton appearance="primary" isLoading={active} isDisabled={!project} onClick={start}>
            Load sample data
          </LoadingButton>
        </Inline>
      ) : (
        <SectionMessage appearance="warning">You need permission to create work items in at least one Jira space.</SectionMessage>
      )}
      {error ? <SectionMessage appearance="error">{error}</SectionMessage> : null}
      {active ? (
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text size="small" color="color.text.subtle">{SAMPLE_PROGRESS[phase]}</Text>
        </Inline>
      ) : null}
      {phase === 'error' ? <SectionMessage appearance="error">{status.job.error}</SectionMessage> : null}
      {last && !active && phase !== 'error' ? (
        <SectionMessage appearance={phase === 'done' && runId ? 'success' : 'information'} title={phase === 'done' && runId ? 'Sample data is ready' : `Sample data loaded ${timeAgo(last.at)}`}>
          <Stack space="space.100">
            {firstConflict ? (
              <Text>
                Open{' '}
                <Link href={firstConflict.url} openNewTab>
                  {firstConflict.key}
                </Link>{' '}
                and look at the Precedent section on the right: it flags the Google SSO plan as a conflict. Conflict checks can take
                another minute to finish.
              </Text>
            ) : null}
            <Inline space="space.100" alignBlock="center" shouldWrap>
              {last.page?.url ? (
                <Link href={last.page.url} openNewTab>
                  Sample page
                </Link>
              ) : (
                <Text size="small">Decisions were added directly.</Text>
              )}
              {(last.issues ?? []).map((i) => (
                <Link key={i.id} href={i.url} openNewTab>
                  {i.key}
                </Link>
              ))}
            </Inline>
            <Text size="small" color="color.text.subtle">
              The release-train decision waits in the Review inbox. Confirm it, then re-check the Friday deploy work item to see it
              flagged too.
            </Text>
            {confirmRemove ? (
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Text size="small">
                  Permanently delete the {last.issues?.length ?? 0} sample work items and dismiss the sample decisions?
                </Text>
                <LoadingButton appearance="danger" isLoading={removing} onClick={remove}>
                  Remove
                </LoadingButton>
                <Button appearance="subtle" onClick={() => setConfirmRemove(false)}>
                  Cancel
                </Button>
              </Inline>
            ) : (
              <Box>
                <Button appearance="subtle" onClick={() => setConfirmRemove(true)}>
                  Remove sample data
                </Button>
              </Box>
            )}
          </Stack>
        </SectionMessage>
      ) : null}
      {removed ? (
        <SectionMessage appearance="success" title="Sample data removed">
          <Text>
            Dismissed {removed.dismissed} sample decision{removed.dismissed === 1 ? '' : 's'} and deleted {removed.deleted} work item
            {removed.deleted === 1 ? '' : 's'}.{removed.kept.length ? ` Couldn't delete ${removed.kept.join(', ')}; you may not have permission.` : ''}
            {removed.page?.url ? ' The sample page is still in Confluence; delete it there if you like.' : ''}
          </Text>
        </SectionMessage>
      ) : null}
    </Stack>
  );
}

function SettingsTab({ onChanged }) {
  const { loading, data, error } = useRemote('settings.get', {}, []);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (data) setDraft(data.settings);
  }, [data]);

  if (loading || !draft) return <Spinner />;
  if (error) return <SectionMessage appearance="error">{error}</SectionMessage>;

  const spaceOptions = (data.spaces ?? []).map((s) => ({ label: `${s.name} (${s.key})`, value: s.id }));
  const selected = spaceOptions.filter((o) => draft.watchedSpaceIds.includes(o.value));

  const save = async () => {
    setSaving(true);
    setSaved(false);
    try {
      setDraft(await call('settings.save', draft));
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack space="space.300">
      <SampleData onLoaded={onChanged} />
      <Stack space="space.150">
        <Heading size="small">Settings</Heading>
        <Inline space="space.100" alignBlock="center">
          <Toggle
            id="auto-comment"
            label="Comment on work items when a new conflict is found"
            isChecked={draft.autoComment}
            onChange={() => setDraft({ ...draft, autoComment: !draft.autoComment })}
          />
          <Label labelFor="auto-comment">Comment on work items when a new conflict is found</Label>
        </Inline>
        <Inline space="space.100" alignBlock="center">
          <Toggle
            id="auto-confirm"
            label="Treat Confluence /decision items as confirmed decisions"
            isChecked={draft.autoConfirmNative}
            onChange={() => setDraft({ ...draft, autoConfirmNative: !draft.autoConfirmNative })}
          />
          <Label labelFor="auto-confirm">Treat Confluence /decision items as confirmed (otherwise they go to the review inbox)</Label>
        </Inline>
        <Stack space="space.050">
          <Label labelFor="spaces">Watch these Confluence spaces (leave empty to watch all)</Label>
          <Select
            inputId="spaces"
            isMulti
            options={spaceOptions}
            value={selected}
            placeholder={spaceOptions.length ? 'All spaces' : 'Connect Precedent to Confluence to pick spaces'}
            onChange={(opts) => setDraft({ ...draft, watchedSpaceIds: (opts ?? []).map((o) => o.value) })}
          />
        </Stack>
        <Inline space="space.100" alignBlock="center">
          <LoadingButton appearance="primary" isLoading={saving} onClick={save}>
            Save settings
          </LoadingButton>
          {saved ? <Text color="color.text.success">Saved</Text> : null}
        </Inline>
      </Stack>
      <ScanPage />
    </Stack>
  );
}

// ---------------------------------------------------------------------------

const App = () => {
  const [openId, setOpenId] = useState(null);
  const [logging, setLogging] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const refresh = () => setRefreshKey((k) => k + 1);
  const { data: stats } = useRemote('log.stats', {}, [refreshKey]);
  const context = useProductContext();
  const hostShowsTitle = context?.extension?.type === 'jira:globalPage';

  return (
    <Stack space="space.300">
      <Stack space="space.050">
        {hostShowsTitle ? null : <Heading size="large">Decision Log</Heading>}
        <Text color="color.text.subtle">
          What your team decided, why, and what replaced it. Precedent checks new Jira work against every active decision.
        </Text>
      </Stack>
      <Tabs id="precedent-log">
        <TabList>
          <Tab>Decisions</Tab>
          <Tab>
            Review inbox {stats?.counts?.pending ? <Badge appearance="primary">{stats.counts.pending}</Badge> : null}
          </Tab>
          <Tab>Insights</Tab>
          <Tab>Settings</Tab>
        </TabList>
        <TabPanel>
          <Box xcss={{ paddingTop: 'space.200', width: '100%' }}>
            <DecisionsTab onOpen={setOpenId} refreshKey={refreshKey} onLog={() => setLogging(true)} onChanged={refresh} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={{ paddingTop: 'space.200', width: '100%' }}>
            <InboxTab refreshKey={refreshKey} onChanged={refresh} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={{ paddingTop: 'space.200', width: '100%' }}>
            <InsightsTab refreshKey={refreshKey} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box xcss={{ paddingTop: 'space.200', width: '100%' }}>
            <SettingsTab onChanged={refresh} />
          </Box>
        </TabPanel>
      </Tabs>
      <ModalTransition>
        {openId ? <DecisionDetail id={openId} onClose={() => setOpenId(null)} onChanged={refresh} /> : null}
      </ModalTransition>
      <ModalTransition>
        {logging ? (
          <LogDecisionModal
            onClose={() => setLogging(false)}
            onCreated={(d) => {
              setLogging(false);
              refresh();
              setOpenId(d.id);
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
