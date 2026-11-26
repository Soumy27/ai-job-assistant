import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { authFetch } from '../utils/auth';
import Icon from '../components/Icon';

/**
 * Overview — the screen's question: "Where do my applications stand, and
 * which one needs me today?"
 *
 * The pipeline answers it, so the pipeline is the biggest block: one divided
 * ledger strip rather than four KPI tiles, counts set as ledger columns, and
 * the single chart hue on the stage actually holding the most applications.
 */

// The product's own stages, in the order an application moves through them.
const STAGES = ['Saved', 'Applied', 'Interviewing', 'Offer', 'Rejected'];

function timeAgo(iso) {
  if (!iso) return '—';
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return `${Math.floor(days / 7)}w ago`;
}

// Pale tint, dark ink of the same hue. Only the stages that mean something
// carry a hue; everything settled or neutral stays grey.
const STAGE_PILL = {
  Saved: 'bg-pill-neutral-bg text-pill-neutral-ink',
  Applied: 'bg-pill-neutral-bg text-pill-neutral-ink',
  Interviewing: 'bg-pill-warning-bg text-pill-warning-ink',
  Offer: 'bg-pill-positive-bg text-pill-positive-ink',
  Rejected: 'bg-pill-negative-bg text-pill-negative-ink',
};

const MAIL_PILL = {
  'Interview Invite': 'bg-pill-warning-bg text-pill-warning-ink',
  Offer: 'bg-pill-positive-bg text-pill-positive-ink',
  Rejection: 'bg-pill-negative-bg text-pill-negative-ink',
  'Application Received': 'bg-pill-neutral-bg text-pill-neutral-ink',
  'Job Alert': 'bg-pill-neutral-bg text-pill-neutral-ink',
  'Job-related': 'bg-pill-neutral-bg text-pill-neutral-ink',
};

export default function Dashboard() {
  const [apps, setApps] = useState([]);
  const [loadingApps, setLoadingApps] = useState(true);
  const [appsError, setAppsError] = useState('');

  const [profileComplete, setProfileComplete] = useState(100);

  const [showAdd, setShowAdd] = useState(false);
  const [newCompany, setNewCompany] = useState('');
  const [newRole, setNewRole] = useState('');
  const [saving, setSaving] = useState(false);
  const [addError, setAddError] = useState('');

  const [stageFilter, setStageFilter] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [rowNote, setRowNote] = useState('');
  const [undoApp, setUndoApp] = useState(null);
  const pendingDelete = useRef(null); // { app, index, timer }

  const [gmailConfigured, setGmailConfigured] = useState(null); // null = unknown
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailMsgs, setGmailMsgs] = useState([]);
  const [gmailScanning, setGmailScanning] = useState(false);
  const [gmailNote, setGmailNote] = useState('');

  useEffect(() => {
    authFetch('/api/profile')
      .then((r) => r.json())
      .then((data) => {
        const fields = [
          data.personalInfo?.firstName, data.personalInfo?.lastName,
          data.personalInfo?.email, data.personalInfo?.phone,
          data.personalInfo?.location, data.academicInfo?.college,
          data.academicInfo?.degree, data.professionalInfo?.skills,
          data.professionalInfo?.currentRole, data.bio,
        ];
        const filled = fields.filter((f) => f && String(f).trim()).length;
        setProfileComplete(Math.round((filled / fields.length) * 100));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    authFetch('/api/applications')
      .then((r) => r.json())
      .then((data) => setApps(data.applications || []))
      .catch(() => setAppsError('Could not load your applications.'))
      .finally(() => setLoadingApps(false));
  }, []);

  // Ask the server which integrations it actually has, so we never offer a
  // control that is guaranteed to fail.
  useEffect(() => {
    authFetch('/api/gmail/status')
      .then((r) => r.json())
      .then((d) => {
        setGmailConfigured(Boolean(d?.configured));
        setGmailConnected(Boolean(d?.connected));
      })
      .catch(() => setGmailConfigured(false));
  }, []);

  useEffect(() => {
    const g = new URLSearchParams(window.location.search).get('gmail');
    if (g === 'connected') {
      setGmailNote('Gmail connected. Scan your inbox to find application updates.');
      window.history.replaceState({}, '', '/');
    } else if (g === 'error') {
      setGmailNote('Gmail connection failed. Try connecting again.');
      window.history.replaceState({}, '', '/');
    }
  }, []);

  const countBy = (s) => apps.filter((a) => a.status === s).length;
  const counts = STAGES.map((s) => ({ stage: s, n: countBy(s) }));

  // The one hue marks the stage holding the most applications — the live part
  // of the pipeline. With nothing in it yet, nothing is marked.
  const peak = counts.reduce((best, c) => (c.n > best.n ? c : best), { stage: null, n: 0 });
  const liveStage = peak.n > 0 ? peak.stage : null;

  const open = counts
    .filter((c) => c.stage !== 'Rejected')
    .reduce((sum, c) => sum + c.n, 0);

  // The finding: the one fact that most needs attention today.
  const interviewing = countBy('Interviewing');
  const offers = countBy('Offer');
  let finding;
  if (apps.length === 0) finding = 'Nothing tracked yet. Add the first application to start the pipeline.';
  else if (offers > 0) finding = `${offers} offer${offers > 1 ? 's' : ''} waiting on your decision.`;
  else if (interviewing > 0) finding = `${interviewing} application${interviewing > 1 ? 's' : ''} at interview stage.`;
  else finding = `${open} application${open === 1 ? '' : 's'} still open, none at interview yet.`;

  const handleAdd = async () => {
    if (!newCompany.trim() || !newRole.trim()) return;
    setSaving(true);
    try {
      const res = await authFetch('/api/applications', {
        method: 'POST',
        body: JSON.stringify({ company: newCompany.trim(), role: newRole.trim(), status: 'Applied' }),
      });
      const data = await res.json();
      if (!res.ok || !data.application) throw new Error(data.error || 'Could not add it.');
      setApps((prev) => [data.application, ...prev]);
      setNewCompany('');
      setNewRole('');
      setAddError('');
      setShowAdd(false);
    } catch (err) {
      setAddError(err.message === 'Failed to fetch' ? 'Could not reach the server.' : err.message);
    } finally {
      setSaving(false);
    }
  };

  // Optimistic: the pill changes the moment you pick a stage, and snaps back
  // with a note if the server refuses.
  const handleStage = async (app, status) => {
    const prev = app.status;
    if (status === prev) return;
    setRowNote('');
    setApps((list) => list.map((a) => (a.id === app.id ? { ...a, status } : a)));
    try {
      const res = await authFetch(`/api/applications/${app.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setApps((list) => list.map((a) => (a.id === app.id ? { ...a, status: prev } : a)));
      setRowNote(`Could not move ${app.company} to ${status}. Try again.`);
    }
  };

  // Delete is deferred five seconds behind an Undo, rather than guarded by a
  // confirm dialog: a mis-click costs one click to reverse, and the common
  // case costs nothing.
  const restore = (p) =>
    setApps((list) => {
      const next = [...list];
      next.splice(Math.min(p.index, next.length), 0, p.app);
      return next;
    });

  const flushDelete = () => {
    const p = pendingDelete.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingDelete.current = null;
    setUndoApp(null);
    // keepalive: the request still completes if this flush runs because the
    // user navigated away or closed the tab.
    authFetch(`/api/applications/${p.app.id}`, { method: 'DELETE', keepalive: true })
      .then((r) => {
        if (!r.ok) throw new Error();
      })
      .catch(() => {
        restore(p);
        setRowNote(`Could not remove ${p.app.company}. It is back in the list.`);
      });
  };

  const handleDelete = (app) => {
    flushDelete(); // one pending removal at a time
    setRowNote('');
    const index = apps.findIndex((a) => a.id === app.id);
    setApps((list) => list.filter((a) => a.id !== app.id));
    pendingDelete.current = { app, index, timer: setTimeout(flushDelete, 5000) };
    setUndoApp(app);
  };

  const handleUndo = () => {
    const p = pendingDelete.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingDelete.current = null;
    setUndoApp(null);
    restore(p);
  };

  // Leaving the page or closing the tab commits a pending removal.
  useEffect(() => {
    window.addEventListener('pagehide', flushDelete);
    return () => {
      window.removeEventListener('pagehide', flushDelete);
      flushDelete();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!showAdd) return;
    const onKey = (e) => e.key === 'Escape' && setShowAdd(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showAdd]);

  const handleConnectGmail = async () => {
    try {
      const res = await authFetch('/api/gmail/auth-url');
      const data = await res.json();
      if (data.url) window.location.href = data.url;
      else setGmailNote(data.error || 'Could not start the Gmail connection.');
    } catch {
      setGmailNote('Could not reach the server.');
    }
  };

  const handleDisconnectGmail = async () => {
    setGmailNote('');
    try {
      const res = await authFetch('/api/gmail/disconnect', { method: 'POST' });
      if (!res.ok) throw new Error();
      setGmailConnected(false);
      setGmailMsgs([]);
      setGmailNote('Gmail disconnected, and access revoked at Google.');
    } catch {
      setGmailNote('Could not disconnect Gmail. Try again.');
    }
  };

  const handleScanGmail = async () => {
    setGmailScanning(true);
    setGmailNote('');
    try {
      const res = await authFetch('/api/gmail/scan', { method: 'POST', body: JSON.stringify({}) });
      const data = await res.json();
      if (data.needsReconnect) {
        // The stored refresh token died (revoked, or expired because the
        // OAuth app is still in Testing). Send them back to Connect.
        setGmailConnected(false);
        setGmailMsgs([]);
        setGmailNote(data.error);
      } else if (res.status === 400 && data.connected === false) {
        setGmailConnected(false);
        setGmailNote('Gmail is not connected yet.');
      } else if (res.ok) {
        setGmailConnected(true);
        setGmailMsgs(data.opportunities || []);
        setGmailNote(
          data.count === 0
            ? 'No job-related mail in the last 30 days.'
            : `${data.count} job-related email${data.count === 1 ? '' : 's'} in the last 30 days.`
        );
      } else {
        setGmailNote(data.error || 'The scan failed.');
      }
    } catch {
      setGmailNote('Could not reach the server.');
    } finally {
      setGmailScanning(false);
    }
  };

  const PAGE = 8;
  const filtered = stageFilter ? apps.filter((a) => a.status === stageFilter) : apps;
  const recent = showAll ? filtered : filtered.slice(0, PAGE);

  return (
    <div className="mx-auto max-w-[1100px]">
      {/* Title row: a noun title, the finding under it, the main job at the right. */}
      <header className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-title tracking-tight">Overview</h1>
          <p className="mt-1 text-body text-muted">{finding}</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setShowAdd(true)}>
          <Icon name="plus" />
          Add application
        </button>
      </header>

      {profileComplete < 80 && (
        <Link
          to="/profile"
          className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border border-border bg-surface px-4 py-3 transition-colors hover:bg-[#fafafa]"
        >
          <span className="flex items-start gap-[10px] text-body">
            <Icon name="info" className="mt-[3px] shrink-0 text-muted" />
            <span>
              Your profile is <span className="fig">{profileComplete}%</span> complete. Autofill
              works better when it is full.
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-body text-muted">
            Complete <Icon name="arrowRight" />
          </span>
        </Link>
      )}

      {/* The pipeline: one container divided by hairlines, not five cards. */}
      <section aria-labelledby="pipeline-h" className="panel mb-3">
        <div className="flex items-baseline justify-between border-b border-rule px-5 py-3">
          <h2 id="pipeline-h" className="text-section">Pipeline</h2>
          <span className="text-small text-muted">
            <span className="fig">{open}</span> open · <span className="fig">{apps.length}</span> tracked
          </span>
        </div>
        {/* One column on a phone, five across from sm: five stages never
            divide into two or three columns without leaving an orphan cell. */}
        <div className="grid grid-cols-1 divide-y divide-rule sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          {counts.map(({ stage, n }) => {
            const active = stageFilter === stage;
            return (
              <button
                type="button"
                key={stage}
                aria-pressed={active}
                onClick={() => setStageFilter(active ? null : stage)}
                className={[
                  'flex cursor-pointer items-baseline justify-between px-5 py-3 text-left transition-colors sm:block sm:py-4',
                  active ? 'bg-raised' : 'hover:bg-[#fafafa]',
                ].join(' ')}
              >
                <div className="text-small text-muted">{stage}</div>
                <div
                  className={[
                    'fig text-kpi sm:mt-1',
                    n === 0 ? 'text-muted' : stage === liveStage ? 'text-chart-3' : 'text-text',
                  ].join(' ')}
                >
                  {n}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* items-start: each panel is as tall as its own content. Stretching the
          shorter one to match its neighbour leaves a blank band inside it. */}
      <div className="grid items-start gap-3 lg:grid-cols-[1.6fr_1fr]">
        {/* Applications */}
        <section aria-labelledby="apps-h" className="panel">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rule px-5 py-3">
            <h2 id="apps-h" className="text-section">
              Applications
              {stageFilter && <span className="text-muted"> · {stageFilter}</span>}
            </h2>
            {stageFilter ? (
              <button
                type="button"
                className="cursor-pointer text-small text-muted underline underline-offset-2 hover:text-text"
                onClick={() => setStageFilter(null)}
              >
                Show every stage
              </button>
            ) : (
              filtered.length > recent.length && (
                <span className="text-small text-muted">
                  showing <span className="fig">{recent.length}</span> of <span className="fig">{filtered.length}</span>
                </span>
              )
            )}
          </div>

          {rowNote && (
            <p role="alert" className="border-b border-rule px-5 py-2 text-small text-negative">{rowNote}</p>
          )}

          {loadingApps ? (
            <p className="px-5 py-8 text-body text-muted">Loading…</p>
          ) : appsError ? (
            <p className="px-5 py-8 text-body text-negative">{appsError}</p>
          ) : apps.length === 0 ? (
            <div className="px-5 py-8">
              <p className="text-body text-muted">
                No applications yet. Each one you add moves through Saved, Applied, Interviewing and
                then Offer or Rejected.
              </p>
              <button type="button" className="btn btn-secondary mt-4" onClick={() => setShowAdd(true)}>
                Add the first one
              </button>
            </div>
          ) : recent.length === 0 ? (
            <p className="px-5 py-8 text-body text-muted">Nothing at {stageFilter} right now.</p>
          ) : (
            <>
              <table className="w-full table-fixed">
                <thead>
                  <tr className="text-left text-small text-muted">
                    <th scope="col" className="px-5 pb-2 pt-3 font-normal">Company and role</th>
                    <th scope="col" className="w-[132px] px-2 pb-2 pt-3 font-normal">Stage</th>
                    <th scope="col" className="hidden w-[84px] px-2 pb-2 pt-3 text-right font-normal md:table-cell">Added</th>
                    <th scope="col" className="w-[48px] pb-2 pt-3"><span className="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((a) => (
                    <tr key={a.id} className="border-t border-rule">
                      {/* Role sits under the company: one flexible column survives a
                          long name at any width, two narrow ones broke it mid-word. */}
                      <td className="px-5 py-3">
                        <div className="line-clamp-2 break-words text-body" title={a.company}>{a.company}</div>
                        <div className="line-clamp-2 break-words text-small text-muted" title={a.role}>{a.role}</div>
                      </td>
                      <td className="px-2 py-3">
                        <label className="sr-only" htmlFor={`stage-${a.id}`}>Stage for {a.company}</label>
                        <select
                          id={`stage-${a.id}`}
                          className={`pill-select ${STAGE_PILL[a.status] || STAGE_PILL.Saved}`}
                          value={a.status}
                          onChange={(e) => handleStage(a, e.target.value)}
                        >
                          {STAGES.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </td>
                      {/* The API maps the column to camelCase (db.js mapAppRow). */}
                      <td className="fig hidden px-2 py-3 text-right text-small text-muted md:table-cell">{timeAgo(a.createdAt)}</td>
                      <td className="py-3 pr-3 text-right">
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Remove ${a.company}`}
                          title="Remove"
                          onClick={() => handleDelete(a)}
                        >
                          <Icon name="trash" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtered.length > PAGE && (
                <div className="border-t border-rule px-5 py-3">
                  <button
                    type="button"
                    className="cursor-pointer text-small text-muted underline underline-offset-2 hover:text-text"
                    onClick={() => setShowAll((v) => !v)}
                  >
                    {showAll ? 'Show fewer' : `Show all ${filtered.length}`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* Gmail */}
        <section aria-labelledby="mail-h" className="panel">
          <div className="flex items-baseline justify-between border-b border-rule px-5 py-3">
            <h2 id="mail-h" className="text-section">Inbox scan</h2>
            {gmailConfigured && gmailConnected && (
              <button
                type="button"
                className="btn btn-quiet h-7 px-2 text-small"
                onClick={handleScanGmail}
                disabled={gmailScanning}
              >
                <Icon name="refresh" size={14} />
                {gmailScanning ? 'Scanning…' : 'Scan'}
              </button>
            )}
          </div>

          <div className="px-5 py-4">
            {gmailConfigured === null ? (
              <p className="text-body text-muted">Checking…</p>
            ) : gmailConfigured === false ? (
              // Honest unavailable state instead of a button that always fails.
              <p className="text-body text-muted">
                Mail scanning is turned off on this server, so there is nothing to connect to yet.
                Track applications by hand in the meantime.
              </p>
            ) : gmailConnected ? (
              <>
                <p className="text-body text-muted">
                  Connected. Scanning reads the last 30 days of mail, read-only, and sorts job
                  replies by what they are.
                </p>
                <button
                  type="button"
                  className="mt-3 cursor-pointer text-small text-muted underline underline-offset-2 hover:text-text disabled:cursor-not-allowed"
                  onClick={handleDisconnectGmail}
                  disabled={gmailScanning}
                >
                  Disconnect Gmail
                </button>
              </>
            ) : (
              <>
                <p className="text-body text-muted">
                  Reads the last 30 days of mail, read-only, and sorts job replies by what they are.
                </p>
                <button type="button" className="btn btn-secondary mt-4" onClick={handleConnectGmail}>
                  <Icon name="mail" />
                  Connect Gmail
                </button>
              </>
            )}

            {gmailNote && <p className="mt-3 text-small text-muted">{gmailNote}</p>}
          </div>

          {gmailMsgs.length > 0 && (
            <ul className="border-t border-rule">
              {gmailMsgs.slice(0, 6).map((m) => (
                <li key={m.id} className="border-b border-rule px-5 py-3 last:border-b-0">
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-body">{m.subject || '(no subject)'}</span>
                    <span className={`pill shrink-0 ${MAIL_PILL[m.classification] || MAIL_PILL['Job-related']}`}>
                      {m.classification}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-small text-muted">{m.from}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {showAdd && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-h"
          onClick={(e) => e.target === e.currentTarget && setShowAdd(false)}
        >
          <form
            className="w-full max-w-sm rounded-card bg-surface p-5 shadow-lg"
            onSubmit={(e) => {
              e.preventDefault();
              handleAdd();
            }}
          >
            <h2 id="add-h" className="text-section">Add application</h2>
            <label className="mt-4 block text-body font-medium" htmlFor="company">Company</label>
            <input
              id="company"
              className="field mt-2"
              value={newCompany}
              onChange={(e) => setNewCompany(e.target.value)}
              autoFocus
            />
            <label className="mt-4 block text-body font-medium" htmlFor="role">Role</label>
            <input
              id="role"
              className="field mt-2"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
            />
            {addError && <p role="alert" className="mt-4 text-body text-negative">{addError}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn btn-quiet" onClick={() => setShowAdd(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving || !newCompany.trim() || !newRole.trim()}
              >
                {saving ? 'Saving…' : 'Add'}
              </button>
            </div>
          </form>
        </div>
      )}
      {undoApp && (
        <div role="status" className="undo-bar">
          <span className="min-w-0 truncate">Removed {undoApp.company}</span>
          <button type="button" className="shrink-0 cursor-pointer font-medium underline underline-offset-2" onClick={handleUndo}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
