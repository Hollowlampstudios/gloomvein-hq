// Jobs tab (the Jobs button, #jobs): Georg's job hunt, filled by projects/income/tools/job_pipeline.py (07:00 alerts)
// and job_hq_sync.py (the conversation with each job's contact, every 30 minutes). Same stone cards as Outreach.
import { escapeHtml as e } from './render.js?v=3bf70998-1796808810';
import { formatSast } from './lib.js?v=3bf70998-1796808810';

// The same key as job_pipeline.py norm()/key(), so a job added by hand matches the alert copy.
export function norm(s) {
  return String(s ?? '').toLowerCase()
    .replace(/\((pty|uk)\)|\b(pty|ltd|limited|inc|llc|plc|group|holdings|south africa|sa)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}
export const jobKey = (title, company) => `${norm(title)}|${norm(company)}`;

const DAY = 86400e3;
export const FOLLOW_UP_DAYS = 7;
const ACTIVE = ['applied', 'interview', 'offer'];
const CLOSED = ['rejected', 'skipped'];
export const todayIso = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' });
const day = (d) => (d ? formatSast(d.length === 10 ? `${d}T10:00:00Z` : d).split(' ').slice(0, 2).join(' ') : '');
const safeUrl = (u) => (/^https:\/\//i.test(u ?? '') ? e(u) : '');

export function attachJobMessages(jobs, messages) {
  const by = new Map();
  for (const m of messages ?? []) (by.get(m.job_key) ?? by.set(m.job_key, []).get(m.job_key)).push(m);
  const at = (m) => Date.parse(m.sent_at ?? 0) || 0;
  return jobs.map((j) => ({ ...j, messages: (by.get(j.key) ?? []).sort((a, b) => at(a) - at(b)) }));
}

// What needs doing about a job now: one state, most urgent first.
export function jobState(j, now) {
  if (CLOSED.includes(j.status)) return j.status;
  const last = j.messages?.at(-1);
  if (last?.direction === 'in') return 'your_turn';
  if (j.next_date && Date.parse(`${j.next_date}T23:59:59+02:00`) < now.getTime()) return 'overdue';
  if (j.status === 'offer' || j.status === 'interview') return j.status;
  if (j.status === 'applied') {
    const since = Date.parse(last?.sent_at ?? (j.applied_at ? `${j.applied_at}T12:00:00+02:00` : '')) || null;
    return since && now.getTime() - since >= FOLLOW_UP_DAYS * DAY ? 'follow_up' : 'waiting';
  }
  return j.status === 'saved' ? 'saved' : 'new';
}

const NEEDS_YOU = ['your_turn', 'overdue', 'follow_up'];
export const JOB_FILTERS = {
  review: (j) => j.status === 'new' || j.status === 'saved',
  needs_you: (j, s) => NEEDS_YOU.includes(s),
  applied: (j) => ACTIVE.includes(j.status),
  closed: (j) => CLOSED.includes(j.status),
  all: () => true,
};
const TAG = {
  your_turn: ['YOUR TURN', 'ember'], overdue: ['NEXT STEP DUE', 'ember'], follow_up: ['FOLLOW UP', 'red'],
  offer: ['OFFER', 'gold'], interview: ['INTERVIEW', 'teal'], waiting: ['APPLIED', 'grey'], saved: ['SAVED', 'grey'],
  new: ['NEW', 'grey'], rejected: ['REJECTED', 'grey'], skipped: ['SKIPPED', 'grey'],
};
const RANK = { your_turn: 0, overdue: 1, follow_up: 2, offer: 3, interview: 4, waiting: 5, saved: 6, new: 7, rejected: 8, skipped: 9 };
const STATUSES = [['new', 'New'], ['saved', 'Saved for later'], ['applied', 'Applied'], ['interview', 'Interviewing'],
  ['offer', 'Offer'], ['rejected', 'Rejected'], ['skipped', 'Skipped']];
// The next move for each status, as one-tap buttons.
const QUICK = {
  new: [['applied', 'I applied'], ['saved', 'Later'], ['skipped', 'Skip']],
  saved: [['applied', 'I applied'], ['skipped', 'Skip']],
  applied: [['interview', 'Interview'], ['rejected', 'Rejected']],
  interview: [['offer', 'Offer'], ['rejected', 'Rejected']],
  offer: [], rejected: [['new', 'Reopen']], skipped: [['new', 'Reopen']],
};

export function jobsSummary(jobs, now) {
  const states = jobs.map((j) => jobState(j, now));
  const weekAgo = now.getTime() - 7 * DAY;
  const today = todayIso(now);
  const stat = (n, label) => `<div class="stat"><b>${n}</b><small>${label}</small></div>`;
  const review = jobs.filter((j) => j.status === 'new');
  return `<div class="strip">
${stat(review.length, `to review${review.some((j) => j.first_seen === today) ? `, ${review.filter((j) => j.first_seen === today).length} new today` : ''}`)}
${stat(states.filter((s) => NEEDS_YOU.includes(s)).length, 'need you')}
${stat(jobs.filter((j) => j.applied_at && Date.parse(`${j.applied_at}T12:00:00+02:00`) >= weekAgo).length, 'applied this week')}
${stat(jobs.filter((j) => j.applied_at).length, 'applied in total')}
${stat(jobs.filter((j) => j.status === 'interview').length, 'interviews')}
${stat(jobs.filter((j) => j.status === 'offer').length, 'offers')}
</div>`;
}

function thread(j) {
  const last = j.messages.length - 1;
  return `<div class="thread">${j.messages.map((m, i) => {
    const who = m.direction === 'out' ? 'You' : e(m.sender || 'Them');
    const paras = String(m.body ?? '').split(/\n\s*\n/).filter((p) => p.trim())
      .map((p) => `<p>${e(p.trim()).replace(/\n/g, '<br>')}</p>`).join('') || '<p>(no text)</p>';
    return `<details class="msg ${m.direction === 'out' ? 'out' : 'in'}"${i === last ? ' open' : ''}>`
      + `<summary>${who}, ${e(m.sent_at ? formatSast(m.sent_at) : '')}${m.subject ? ` · ${e(m.subject)}` : ''}</summary>${paras}</details>`;
  }).join('')}</div>`;
}

function card(j, s) {
  const [tag, colour] = TAG[s];
  const links = (j.links ?? []).map((l) => safeUrl(l.url) && `<a class="btn-link" href="${safeUrl(l.url)}" target="_blank" rel="noopener">Open on ${e(l.site)}</a>`).filter(Boolean).join('');
  const quick = (QUICK[j.status] ?? []).map(([st, txt]) => `<button type="button" data-jquick="${st}"${st === 'applied' ? ' class="gold"' : ''}>${txt}</button>`).join('');
  const chips = [j.score != null && `score ${j.score}`, j.origin === 'manual' ? 'added by you' : j.first_seen && `found ${day(j.first_seen)}`,
    j.applied_at && `applied ${day(j.applied_at)}`].filter(Boolean).map((c) => `<span class="chip">${e(c)}</span>`).join('');
  const lines = [
    `<p class="plays">${e(j.company ?? '')}${j.location ? ` · ${e(j.location)}` : ''}</p>`,
    j.why && `<p class="subject">${e(j.why)}</p>`,
    j.next_step && `<p class="reply">Next: ${e(j.next_step)}${j.next_date ? ` (by ${e(day(j.next_date))})` : ''}</p>`,
    j.snippet && `<p class="subject">${e(j.snippet)}</p>`,
    j.messages.length && thread(j),
    j.notes && `<p class="notes">${e(j.notes)}</p>`,
    j.cover_note && `<details class="c-edit"><summary>Cover note (a draft: read and adjust before sending)</summary><p class="notes">${e(j.cover_note)}</p></details>`,
  ].filter(Boolean).join('');
  return `<article class="creator job s-${s}" data-key="${e(j.key)}">
<div class="c-head"><h3>${e(j.title)}</h3><span class="tag ${colour}">${tag}</span></div>
<div class="chips">${chips}</div>${lines}
<div class="job-actions">${links}${j.cover_note ? '<button type="button" data-jcopy>Copy cover note</button>' : ''}${quick}</div>
<details class="c-edit"><summary>Track this job</summary>
<form class="o-form j-form">
<label>Status <select name="status">${STATUSES.map(([v, t]) => `<option value="${v}"${v === j.status ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
<label>Applied on <input type="date" name="applied_at" value="${e(j.applied_at ?? '')}"></label>
<label>Contact email <input name="contact_email" value="${e(j.contact_email ?? '')}" placeholder="name@company.com or @company.com"></label>
<label>Next step <input name="next_step" maxlength="300" value="${e(j.next_step ?? '')}" placeholder="e.g. follow up with the recruiter"></label>
<label>By <input type="date" name="next_date" value="${e(j.next_date ?? '')}"></label>
<label>Notes <textarea name="notes" maxlength="2000" rows="2">${e(j.notes ?? '')}</textarea></label>
<div><button type="submit" class="gold">Save</button>${j.origin === 'manual' ? ' <button type="button" data-jdelete class="red">Delete</button>' : ''} <span class="o-msg note" aria-live="polite"></span></div>
</form>
<p class="note">With a contact email, your emails with them show on this card (read from your Gmail every 30 minutes while the PC is on). @company.com includes anyone there.</p>
</details>
${j.contact_email ? `<small class="addr">${e(j.contact_email)}</small>` : ''}
</article>`;
}

const EMPTY = { review: 'Nothing new to review. The next alerts are read at 07:00.', needs_you: 'Nothing is waiting on you.',
  applied: 'No applications yet.', closed: 'Nothing closed yet.', all: 'No jobs yet.' };

export function jobCards(jobs, filter, now) {
  const keep = JOB_FILTERS[filter] ?? JOB_FILTERS.review;
  const items = jobs.map((j) => ({ j, s: jobState(j, now) })).filter(({ j, s }) => keep(j, s));
  if (!items.length) return `<p class="note">${EMPTY[filter] ?? EMPTY.all}</p>`;
  items.sort(filter === 'review'
    ? (a, b) => (b.j.status === 'saved') - (a.j.status === 'saved') || (b.j.score ?? 0) - (a.j.score ?? 0)
    : (a, b) => RANK[a.s] - RANK[b.s] || String(b.j.updated_at ?? b.j.first_seen).localeCompare(String(a.j.updated_at ?? a.j.first_seen)));
  return items.map(({ j, s }) => card(j, s)).join('\n');
}
