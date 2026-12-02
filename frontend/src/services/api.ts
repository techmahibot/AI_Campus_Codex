export type User = { id: string; name: string; email: string; timezone: string; onboardingCompleted: boolean };
export type Profile = User & { dailyStudyMinutes: number; sessionMinutes: number; studyStart: string; studyEnd: string; studyDays: number[] };
export type Assignment = { id: string; title: string; subject: string; description: string; dueAt: string; estimatedMinutes: number; priority: 'low' | 'medium' | 'high'; completed: boolean };
export type Exam = { id: string; title: string; subject: string; syllabus: string; startsAt: string; preparationMinutes: number };
export type Task = { id: string; title: string; subject: string; dueAt: string; minutes: number; completed: boolean };
export type Message = { id?: string; role: string; content: string; mode?: string };
export type Proposal = { id: string; tasks: { title: string; subject: string; minutes: number; dueAt: string }[]; notice: string };
export type Dashboard = { assignments: Assignment[]; exams: Exam[]; tasks: Task[]; priorities: (Assignment & { score: number })[]; stats: { pending: number; completed: number; overdue: number; upcomingExams: number } };
let token = '';
let refreshFlight: Promise<{ user: User; accessToken: string }> | null = null;
export function clearToken() { token = ''; }
export function currentAccessToken() { return token; }
export async function renew() {
  if (!refreshFlight) refreshFlight = (async () => {
    const response = await fetch('/api/v1/auth/refresh', { method: 'POST', credentials: 'same-origin' });
    const data = await response.json();
    if (!response.ok) { token = ''; throw new Error(data.error ?? 'Please sign in.'); }
    token = data.accessToken;
    return data as { user: User; accessToken: string };
  })().finally(() => { refreshFlight = null; });
  return refreshFlight;
}
export async function api<T>(path: string, method = 'GET', body?: unknown, retry = true): Promise<T> {
  let response: Response;
  try { response = await fetch(`/api/v1${path}`, { method, credentials: 'same-origin', headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }); }
  catch { throw new Error('Cannot reach CampusPilot. Check that the backend is running.'); }
  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    try { await renew(); } catch { window.dispatchEvent(new Event('session-expired')); throw new Error('Session expired. Please sign in again.'); }
    return api<T>(path, method, body, false);
  }
  if (response.status === 204) return undefined as T;
  let data;
  try { data = await response.json(); } catch { throw new Error('The server returned an unreadable response. Check the backend.'); }
  if (!response.ok) throw new Error(data.error ?? 'Request failed.');
  if (path === '/auth/login' || path === '/auth/signup') token = data.accessToken;
  return data as T;
}
