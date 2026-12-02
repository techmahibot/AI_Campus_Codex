import { useEffect, useState, type FormEvent } from 'react';
import { io } from 'socket.io-client';
import { api, currentAccessToken, type Task } from '../services/api.ts';

type Subject = { id: string; name: string; code: string; color: string };
type Class = { id: string; subjectId: string; weekday: number; startsAt: string; endsAt: string; location: string; subject: Subject };
type Attendance = { id: string; status: string; classDate: string; timetable: Class };
type Event = { id: string; title: string; startsAt: string; endsAt: string; kind: string };
type Session = { id: string; title: string; taskId: string | null; startsAt: string; endsAt: string };
type Plan = { id: string; title: string; status: string; timezone: string; sessions: Session[] };
type Notice = { id: string; title: string; body: string; scheduledFor: string; readAt: string | null };
type Analytics = { attendance: { total: number; present: number }; attendanceTarget: number; perSubject: { id: string; name: string; sessions: number; eligibleSessions: number; presentSessions: number; percentage: number | null; eligible: boolean | null; consecutiveSessionsNeeded: number | null }[]; assignments: { total: number; completed: number; overdue: number }; exams: number; study: { completedTasks: number; scheduledSessions: number; minutesScheduled: number } };
type GoogleStatus = { configured: boolean; connected: boolean; email: string | null };
type PushStatus = { configured: boolean; publicKey: string | null; subscribed: boolean };
type Page = 'Timetable' | 'Attendance' | 'Calendar' | 'Study planner' | 'Notifications' | 'Analytics';
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pretty = (date: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(date));
const localInput = (d: Date) => { const date = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return date.toISOString().slice(0, 16); };
const err = (e: unknown) => e instanceof Error ? e.message : 'Could not complete that action.';

export function ChaviWorkspace({ page, tasks, reload, accountTimezone }: { page: Page; tasks: Task[]; reload: () => Promise<void>; accountTimezone: string }) {
  const [subjects, setSubjects] = useState<Subject[]>([]), [classes, setClasses] = useState<Class[]>([]), [attendance, setAttendance] = useState<Attendance[]>([]), [events, setEvents] = useState<Event[]>([]), [plans, setPlans] = useState<Plan[]>([]), [notifications, setNotifications] = useState<Notice[]>([]), [analytics, setAnalytics] = useState<Analytics | null>(null), [google, setGoogle] = useState<GoogleStatus>({ configured: false, connected: false, email: null }), [push, setPush] = useState<PushStatus>({ configured: false, publicKey: null, subscribed: false }), [selected, setSelected] = useState<string[]>([]), [proposal, setProposal] = useState<Plan | null>(null), [unscheduled, setUnscheduled] = useState<string[]>([]), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const [messageTone, setMessageTone] = useState<'error' | 'success'>('error');
  const showError = (error: unknown) => { setMessageTone('error'); setMessage(err(error)); };
  const showSuccess = (text: string) => { setMessageTone('success'); setMessage(text); };
  const [googleResult] = useState(() => new URLSearchParams(window.location.search).get('google_calendar'));
  useEffect(() => {
    if (!googleResult) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('google_calendar');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [googleResult]);
  const [tz, setTz] = useState(accountTimezone);
  const [rangeStart, setRangeStart] = useState(() => localInput(new Date(Date.now() + 86400000)).slice(0, 10));
  const [rangeEnd, setRangeEnd] = useState(() => localInput(new Date(Date.now() + 8 * 86400000)).slice(0, 10));
  const [attendanceTarget, setAttendanceTarget] = useState(() => Number(localStorage.getItem('campusPilotAttendanceTarget')) || 75);
  async function refreshPushStatus() {
    const status = await api<PushStatus>('/notifications/push/status');
    if (status.configured && 'serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('/');
      status.subscribed = !!(await registration?.pushManager.getSubscription());
    } else status.subscribed = false;
    setPush(status);
    return status;
  }
  async function load() {
    setMessage('');
    try {
      if (page === 'Timetable' || page === 'Attendance' || page === 'Calendar' || page === 'Study planner') {
        const results = await Promise.all([api<Subject[]>('/subjects'), api<Class[]>('/timetable')]); setSubjects(results[0]); setClasses(results[1]);
      }
      if (page === 'Attendance') setAttendance(await api<Attendance[]>('/attendance'));
      if (page === 'Calendar') { const [ev, status] = await Promise.all([api<Event[]>('/calendar/events'), api<GoogleStatus>('/integrations/google/status')]); setEvents(ev); setGoogle(status); }
      if (page === 'Study planner') setPlans(await api<Plan[]>('/study-plans'));
      if (page === 'Notifications') { const [items] = await Promise.all([api<Notice[]>('/notifications'), refreshPushStatus()]); setNotifications(items); }
      if (page === 'Analytics') setAnalytics(await api<Analytics>(`/analytics?attendanceTarget=${attendanceTarget}`));
    } catch (e) { showError(e); }
  }
  useEffect(() => { void load(); }, [page, attendanceTarget]);
  useEffect(() => {
    if (page !== 'Notifications') return;
    const token = currentAccessToken(); if (!token) return;
    const socket = io({ path: import.meta.env.VITE_SOCKET_PATH || '/socket.io', transports: ['websocket'], auth: callback => callback({ token: currentAccessToken() }) });
    let active = true;
    const refreshNotifications = async () => {
      try { const items = await api<Notice[]>('/notifications'); if (active) setNotifications(items); }
      catch { /* Keep the current list during transient reconnects; normal page loads show errors. */ }
    };
    socket.on('connect', () => void refreshNotifications());
    // Notifications persist in PostgreSQL. Reconcile across serverless instances and reconnects.
    const timer = window.setInterval(() => void refreshNotifications(), 30000);
    socket.on('notification', (notice: Notice) => setNotifications(current => [notice, ...current.filter(item => item.id !== notice.id)]));
    return () => { active = false; window.clearInterval(timer); socket.disconnect(); };
  }, [page]);
  async function submit(event: FormEvent<HTMLFormElement>, work: (form: FormData) => Promise<unknown>) {
    event.preventDefault(); const element = event.currentTarget, form = new FormData(element); setBusy(true); setMessage('');
    try { await work(form); element.reset(); await load(); await reload(); }
    catch (e) { showError(e); } finally { setBusy(false); }
  }
  async function enableBrowserPush() {
    setBusy(true); setMessage('');
    try {
      if (!push.publicKey || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) throw new Error('Browser push is not supported or configured here.');
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') throw new Error('Allow notifications in your browser to enable reminders.');
      const registration = await navigator.serviceWorker.register('/sw.js');
      const applicationServerKey = Uint8Array.from(atob(push.publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      const data = subscription.toJSON();
      if (!data.endpoint || !data.keys?.p256dh || !data.keys.auth) throw new Error('Your browser returned an incomplete notification subscription.');
      await api('/notifications/push/subscriptions', 'POST', { endpoint: data.endpoint, keys: data.keys });
      await refreshPushStatus();
      showSuccess('Browser reminders are enabled.');
    } catch (e) { showError(e); } finally { setBusy(false); }
  }
  async function disableBrowserPush() {
    setBusy(true); setMessage('');
    try {
      const registration = await navigator.serviceWorker.getRegistration('/');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) { await api('/notifications/push/subscriptions', 'DELETE', { endpoint: subscription.endpoint }); await subscription.unsubscribe(); }
      await refreshPushStatus();
      showSuccess('Browser reminders are disabled.');
    } catch (e) { showError(e); } finally { setBusy(false); }
  }
  async function proposeReschedule(plan: Plan) {
    setBusy(true); setMessage('');
    try {
      const result = await api<{ id: string; sessions: Session[]; unscheduledTaskIds: string[] }>('/study-plans/proposals', 'POST', { replacementForId: plan.id, windowStart: new Date(rangeStart + 'T00:00:00').toISOString(), windowEnd: new Date(rangeEnd + 'T23:59:00').toISOString(), timezone: tz });
      setProposal({ id: result.id, title: 'Proposed reschedule', status: 'proposed', timezone: tz, sessions: result.sessions });
      setUnscheduled(result.unscheduledTaskIds);
      showSuccess('Review the replacement times. Your current schedule stays active until you confirm.');
    } catch (e) { showError(e); } finally { setBusy(false); }
  }
  const field = (label: string, name: string, type = 'text', required = true) => <label>{label}<input name={name} type={type} required={required}/></label>;

  return <section className="campus-workspace">
    {message && <div className={messageTone} role={messageTone === 'error' ? 'alert' : 'status'}>{message}</div>}
    {page === 'Timetable' && <>
      <section className="panel campus-form-panel"><div className="panel-heading"><div><h3>Add a subject</h3><small>Create a course before adding its weekly class times.</small></div></div><form className="campus-form" onSubmit={e => void submit(e, f => api('/subjects', 'POST', { name: f.get('name'), code: f.get('code'), color: f.get('color') }))}>{field('Subject name', 'name')}{field('Course code', 'code', 'text', false)}<label>Color<input name="color" type="color" defaultValue="#43302e"/></label><button className="primary" disabled={busy}>Save subject</button></form></section>
      <section className="panel campus-form-panel"><div className="panel-heading"><div><h3>Add a weekly class</h3><small>Use the weekday and local campus time for this recurring class.</small></div></div><form className="campus-form" onSubmit={e => void submit(e, f => api('/timetable', 'POST', { subjectId: f.get('subjectId'), weekday: Number(f.get('weekday')), startsAt: f.get('startsAt'), endsAt: f.get('endsAt'), location: f.get('location'), effectiveFrom: new Date(String(f.get('effectiveFrom')) + 'T00:00:00').toISOString() }))}><label>Subject<select name="subjectId" required>{subjects.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}</select></label><label>Weekday<select name="weekday">{days.map((d, i) => <option value={i} key={d}>{d}</option>)}</select></label>{field('Start', 'startsAt', 'time')}{field('End', 'endsAt', 'time')}{field('Effective from', 'effectiveFrom', 'date')}<label>Location<input name="location" maxLength={120}/></label><button className="primary" disabled={busy || !subjects.length}>Add to timetable</button></form></section>
      <section className="panel"><div className="panel-heading"><div><h3>Your weekly timetable</h3><small>{classes.length} recurring classes</small></div></div>{classes.length ? classes.map(c => <div className="campus-row" key={c.id}><span className="badge" style={{ background: `${c.subject.color}20`, color: c.subject.color }}>{days[c.weekday]}</span><div><strong>{c.subject.name}</strong><small>{c.startsAt}–{c.endsAt}{c.location ? ` · ${c.location}` : ''}</small></div><button className="icon-button" aria-label={`Remove ${c.subject.name} class`} onClick={() => void api(`/timetable/${c.id}`, 'DELETE').then(load).catch(e => showError(e))}>×</button></div>) : <p className="campus-empty">Add your subjects and weekly class times here.</p>}</section>
    </>}
    {page === 'Timetable' && <section className="panel"><div className="panel-heading"><div><h3>Your subjects</h3><small>Delete a subject only if you also want to remove its timetable and attendance history.</small></div></div>{subjects.map(s => <div className="campus-row" key={s.id}><span className="subject-icon" style={{ color: s.color, background: `${s.color}20` }}>●</span><div><strong>{s.name}</strong><small>{s.code || 'No course code'} · {classes.filter(c => c.subjectId === s.id).length} weekly classes</small></div><button className="icon-button" aria-label={`Delete ${s.name}`} onClick={() => { if (window.confirm(`Delete ${s.name}, its weekly classes, and attendance records?`)) void api(`/subjects/${s.id}`, 'DELETE').then(load).catch(e => showError(e)); }}>×</button></div>)}{!subjects.length && <p className="campus-empty">Add your subjects above to get started.</p>}</section>}
    {page === 'Attendance' && <>
      <section className="panel campus-form-panel"><div className="panel-heading"><div><h3>Record attendance</h3><small>Attendance is tracked by class date. Excused sessions are excluded from eligibility.</small></div></div><form className="campus-form" onSubmit={e => void submit(e, f => api('/attendance', 'POST', { timetableId: f.get('timetableId'), classDate: new Date(String(f.get('classDate')) + 'T12:00:00').toISOString(), status: f.get('status'), note: f.get('note') }))}><label>Class<select name="timetableId" required>{classes.map(c => <option key={c.id} value={c.id}>{days[c.weekday]} · {c.startsAt} · {c.subject.name}</option>)}</select></label>{field('Class date', 'classDate', 'date')}<label>Status<select name="status"><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="excused">Excused</option></select></label><label>Note<input name="note" maxLength={500}/></label><button className="primary" disabled={busy || !classes.length}>Save attendance</button></form></section>
      <section className="panel"><div className="panel-heading"><div><h3>Attendance history</h3><small>{attendance.filter(a => a.status === 'present' || a.status === 'late').length} present or late out of {attendance.filter(a => a.status !== 'excused').length} eligible sessions</small></div></div>{attendance.map(a => <div className="campus-row" key={a.id}><span className={`badge ${a.status === 'absent' ? 'danger' : 'low'}`}>{a.status}</span><div><strong>{a.timetable.subject.name}</strong><small>{new Date(a.classDate).toLocaleDateString('en-IN', { dateStyle: 'medium' })} · {a.timetable.startsAt}</small></div></div>)}{!attendance.length && <p className="campus-empty">Your attendance records will appear here.</p>}</section>
    </>}
    {page === 'Calendar' && <>
      {googleResult === 'connected' && google.connected && <p className="settings-success" role="status">Google Calendar connected. Review the sync details below before syncing.</p>}
      {googleResult === 'error' && <p className="error" role="alert">Google Calendar could not connect. Try again and allow Calendar access on the Google consent screen.</p>}
      <section className="panel campus-form-panel"><div className="panel-heading"><div><h3>Google Calendar</h3><small>{google.connected ? `Connected${google.email ? ` as ${google.email}` : ''}. Two-way sync is connected to your primary Google calendar.` : google.configured ? 'Connect Google Calendar to sync events in both directions.' : 'Google Calendar setup is in progress. Connection will be available once the administrator finishes setup.'}</small></div></div><div className="campus-form"><button className="secondary" disabled={busy || !google.configured} onClick={() => { setBusy(true); setMessage(''); void api<{ url: string }>('/integrations/google/connect', 'POST').then(({ url }) => { window.location.assign(url); }).catch(e => showError(e)).finally(() => setBusy(false)); }}>{google.connected ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}</button>{google.connected && <button className="primary" disabled={busy} onClick={() => { setBusy(true); setMessage(''); void api<{ imported: number; updated: number; deleted: number; created: number; unchanged: number; message: string }>('/integrations/google/sync', 'POST', { start: new Date().toISOString(), end: new Date(Date.now() + 60 * 86400000).toISOString() }).then(async result => { const [updatedEvents, status] = await Promise.all([api<Event[]>('/calendar/events'), api<GoogleStatus>('/integrations/google/status')]); setEvents(updatedEvents); setGoogle(status); const changed = result.imported + result.updated + result.deleted + result.created; showSuccess(changed ? `${result.message} ${result.imported} imported, ${result.updated} updated, ${result.deleted} deleted, ${result.created} uploaded.` : 'Google Calendar is up to date. No changes were needed.'); }).catch(e => showError(e)).finally(() => setBusy(false)); }}>Sync next 60 days</button>}</div><p className="campus-empty">Sync imports events, edits, and deletions from Google Calendar. It also uploads local events in the selected 60-day window; weekly timetable classes and study sessions are not synced.</p></section>
      <section className="panel campus-form-panel"><div className="panel-heading"><div><h3>Add a calendar event</h3><small>Personal events are used as busy time during study scheduling.</small></div></div><form className="campus-form" onSubmit={e => void submit(e, f => api('/calendar/events', 'POST', { title: f.get('title'), startsAt: new Date(String(f.get('startsAt'))).toISOString(), endsAt: new Date(String(f.get('endsAt'))).toISOString(), kind: f.get('kind') }))}>{field('Event title', 'title')}{field('Starts', 'startsAt', 'datetime-local')}{field('Ends', 'endsAt', 'datetime-local')}<label>Type<select name="kind"><option value="personal">Personal</option><option value="other">Other</option></select></label><button className="primary" disabled={busy}>Save event</button></form></section>
      <section className="panel"><div className="panel-heading"><div><h3>Upcoming events</h3><small>Events are shown in your device's local timezone.</small></div></div>{events.map(e => <div className="campus-row" key={e.id}><span className="badge">{e.kind}</span><div><strong>{e.title}</strong><small>{pretty(e.startsAt)} – {pretty(e.endsAt)}</small></div><button className="icon-button" aria-label={`Delete ${e.title}`} onClick={() => void api(`/calendar/events/${e.id}`, 'DELETE').then(load).catch(e => showError(e))}>×</button></div>)}{!events.length && <p className="campus-empty">No events in this date range.</p>}<p className="campus-empty">Weekly classes appear in Timetable. Use Sync above to refresh linked Google events.</p></section>
    </>}
    {page === 'Study planner' && <>
      <section className="panel campus-form-panel"><div className="panel-heading"><div><h3>Find free study time</h3><small>We avoid your timetable, calendar events, and confirmed sessions. Review before committing.</small></div></div><div className="campus-form"><label>Timezone<input value={tz} onChange={e => setTz(e.target.value)} /></label><div className="form-row"><label>From<input type="date" value={rangeStart} onChange={e => setRangeStart(e.target.value)}/></label><label>Through<input type="date" value={rangeEnd} onChange={e => setRangeEnd(e.target.value)}/></label></div><div className="task-picker"><strong>Choose tasks</strong>{tasks.filter(t => !t.completed).map(t => <label key={t.id} className="task-option"><input type="checkbox" checked={selected.includes(t.id)} onChange={e => setSelected(list => e.target.checked ? [...list, t.id] : list.filter(id => id !== t.id))}/><span>{t.title}<small>{t.subject} · {t.minutes} min · due {pretty(t.dueAt)}</small></span></label>)}{!tasks.some(t => !t.completed) && <p className="campus-empty">Create tasks with the AI assistant before scheduling study time.</p>}</div><button className="primary" disabled={busy || !selected.length} onClick={() => { setBusy(true); setMessage(''); void api<{ id: string; sessions: Session[]; unscheduledTaskIds: string[] }>('/study-plans/proposals', 'POST', { taskIds: selected, windowStart: new Date(rangeStart + 'T00:00:00').toISOString(), windowEnd: new Date(rangeEnd + 'T23:59:00').toISOString(), timezone: tz }).then(result => { setProposal({ id: result.id, title: 'Proposed study schedule', status: 'proposed', timezone: tz, sessions: result.sessions }); setUnscheduled(result.unscheduledTaskIds); }).catch(e => showError(e)).finally(() => setBusy(false)); }}>{busy ? 'Finding free time…' : 'Propose schedule'}</button></div>
        {proposal && <div className="proposal"><strong>Review schedule proposal</strong>{proposal.sessions.map(s => <div className="proposal-task" key={s.id}><span>{s.title}<small>{pretty(s.startsAt)}</small></span><b>{Math.round((new Date(s.endsAt).getTime() - new Date(s.startsAt).getTime()) / 60000)}m</b></div>)}{unscheduled.length > 0 && <p className="notice">{unscheduled.length} task(s) did not fit the selected window or before their due dates.</p>}<button className="primary" disabled={busy || !proposal.sessions.length} onClick={() => { setBusy(true); void api(`/study-plans/${proposal.id}/confirm`, 'POST').then(async () => { setProposal(null); setSelected([]); await load(); }).catch(e => showError(e)).finally(() => setBusy(false)); }}>Confirm schedule</button><button className="text-button" disabled={busy} onClick={() => { setBusy(true); void api(`/study-plans/${proposal.id}`, 'DELETE').then(() => setProposal(null)).catch(e => showError(e)).finally(() => setBusy(false)); }}>Discard proposal</button></div>}</section>
      <section className="panel"><div className="panel-heading"><div><h3>Confirmed study sessions</h3><small>Reschedule any plan; the old time remains active until you confirm its replacement.</small></div></div>{plans.filter(p => p.status === 'confirmed').map(plan => <div className="plan-block" key={plan.id}><div className="campus-row"><strong>{plan.title}</strong><button className="secondary" disabled={busy} onClick={() => void proposeReschedule(plan)}>Propose reschedule</button></div>{[...plan.sessions].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map(s => <div className="campus-row" key={s.id}><span className="badge low">Study</span><div><strong>{s.title}</strong><small>{pretty(s.startsAt)} – {pretty(s.endsAt)}</small></div></div>)}</div>)}{!plans.some(p => p.status === 'confirmed') && <p className="campus-empty">Confirmed study sessions will appear here.</p>}</section>
    </>}
    {page === 'Notifications' && <><section className="panel campus-form-panel"><div className="panel-heading"><div><h3>Browser notifications</h3><small>{push.configured ? 'Receive assignment, exam, and study-session reminders even when CampusPilot is not open.' : 'Browser push needs VAPID keys configured by the app owner. In-app and live notifications remain available.'}</small></div></div>{push.configured && <button className={push.subscribed ? 'secondary' : 'primary'} disabled={busy} onClick={() => void (push.subscribed ? disableBrowserPush() : enableBrowserPush())}>{push.subscribed ? 'Disable browser notifications' : 'Enable browser notifications'}</button>}</section><section className="panel"><div className="panel-heading"><div><h3>Your reminders</h3><small>In-app reminders for upcoming assignments, exams, and confirmed study sessions.</small></div></div>{notifications.map(n => <div className={`campus-row ${n.readAt ? 'notification-read' : ''}`} key={n.id}><span className="badge">{pretty(n.scheduledFor)}</span><div><strong>{n.title}</strong><small>{n.body}</small></div>{!n.readAt && <button className="text-button" onClick={() => void api(`/notifications/${n.id}/read`, 'PATCH').then(load).catch(e => showError(e))}>Mark read</button>}</div>)}{!notifications.length && <p className="campus-empty">Reminders will appear here during the 24 hours before a due item.</p>}</section></>}
    {page === 'Analytics' && <>{analytics && <>
      <div className="stats-grid">{[{ label: 'Attendance', value: analytics.attendance.total ? `${Math.round(analytics.attendance.present / analytics.attendance.total * 100)}%` : '—', hint: `${analytics.attendance.present} present or late` }, { label: 'Assignments', value: `${analytics.assignments.completed}/${analytics.assignments.total}`, hint: `${analytics.assignments.overdue} overdue` }, { label: 'Exams', value: analytics.exams, hint: 'In your workspace' }, { label: 'Study time', value: `${Math.round(analytics.study.minutesScheduled / 60)}h`, hint: `${analytics.study.scheduledSessions} sessions scheduled` }].map(item => <section className="stat-card" key={item.label}><div><span>{item.label}</span></div><strong>{item.value}</strong><small>{item.hint}</small></section>)}</div>
      <section className="panel campus-form-panel"><div className="panel-heading"><div><h3>Attendance eligibility estimate</h3><small>Uses recorded classes only, excludes excused sessions, and does not replace your institution's policy.</small></div></div><label>Minimum attendance target (%)<select value={attendanceTarget} onChange={e => { const value = Number(e.target.value); setAttendanceTarget(value); localStorage.setItem('campusPilotAttendanceTarget', String(value)); }}>{Array.from({ length: 11 }, (_, i) => 50 + i * 5).map(value => <option value={value} key={value}>{value}%</option>)}</select></label></section>
      <section className="panel"><div className="panel-heading"><div><h3>Attendance by subject</h3><small>Present and late count toward attendance. Excused classes do not.</small></div></div>{analytics.perSubject.map(s => { const status = s.eligible === null ? 'No records yet' : s.eligible ? `Meets ${attendanceTarget}% target` : s.consecutiveSessionsNeeded === null ? 'Cannot reach this target after recorded absences' : `${s.consecutiveSessionsNeeded} consecutive attended sessions needed`; return <div className="analytics-row" key={s.id}><span>{s.name}</span><div className="analytics-track"><i style={{ width: `${s.percentage ?? 0}%` }}/></div><strong>{s.percentage === null ? 'No records' : `${s.percentage}%`}</strong><small>{s.presentSessions}/{s.eligibleSessions} eligible classes · {status}</small></div>; })}{!analytics.perSubject.length && <p className="campus-empty">Add subjects and attendance records to see analytics.</p>}</section>
    </>}</>}
  </section>;
}
