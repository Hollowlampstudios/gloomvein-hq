import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js?v=600b51f5-1796773737';
import { todayStrip, platformCards, postsTable, accountsSection, manualList, manualPosts, totalsStrip, outreachSummary, outreachCards } from './render.js?v=600b51f5-1796773737';
import { attachJobMessages, jobsSummary, jobCards, jobKey, todayIso, JOB_FILTERS } from './jobs.js?v=600b51f5-1796773737';
import { trendSnapshots, parseDuration, formatDuration, parseMultiplier, formatMultiplier, staleText, attachMessages, formatSast } from './lib.js?v=600b51f5-1796773737';

// Implicit flow: the link works even when it is opened on a different device from the one that asked for it.
const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, detectSessionInUrl: true, flowType: 'implicit' },
});
const $ = (id) => document.getElementById(id);
const PAGE_URL = location.origin + location.pathname;
const PROJECT_LINK = 'https://supabase.com/dashboard/project/lrbrvcucomiygzbmvlwx';

let data = { snapshots: [], posts: [], statuses: [], accounts: [], kofi: [], totals: [], outreach: [] };
let sortKey = 'newest';
let outreachFilter = 'all';
let jobFilter = 'review';
let jobs = null; // null until loaded; the Jobs tab loads on its own so a problem there never blanks the dashboard
const CONTACT = /^[^\s@]*@[^\s@]+\.[^\s@]+$/;

async function load() {
  // The view does the week maths in the database: raw snapshots would be cut at 1000 rows (about 3.5 days).
  const [trends, posts, statuses, accounts, kofi, totals, outreach, messages] = await Promise.all([
    sb.from('metric_trends').select('*'),
    sb.from('posts').select('*').order('posted_at', { ascending: false, nullsFirst: false }).limit(200),
    sb.from('source_status').select('*'),
    sb.from('accounts').select('*'),
    sb.from('kofi').select('amount,currency,at'),
    sb.from('post_totals').select('*'),
    sb.from('outreach').select('*'),
    sb.from('outreach_messages').select('*').order('sent_at', { ascending: true }),
  ]);
  const failed = [trends, posts, statuses, accounts, kofi, totals, outreach, messages].find((r) => r.error);
  if (failed) {
    showProblem(failed.error.message);
    return;
  }
  $('problem').hidden = true;
  data = { snapshots: trendSnapshots(trends.data), posts: posts.data, statuses: statuses.data, accounts: accounts.data, kofi: kofi.data, totals: totals.data, outreach: attachMessages(outreach.data, messages.data) };
  render();
  loadJobs();
}

async function loadJobs() {
  const [j, m] = await Promise.all([
    sb.from('jobs').select('*').limit(2000),
    sb.from('job_messages').select('*').limit(5000),
  ]);
  if (j.error || m.error) {
    $('j-cards').innerHTML = `<p class="problem">Couldn't load the jobs (${(j.error ?? m.error).message}).</p>`;
    return;
  }
  jobs = attachJobMessages(j.data, m.data);
  renderJobs();
}

function renderJobs() {
  if (!jobs) return;
  const now = new Date();
  $('j-summary').innerHTML = jobsSummary(jobs, now);
  // Keep a half-typed note: don't redraw the cards while one of their fields has focus.
  if (!$('j-cards').contains(document.activeElement)) $('j-cards').innerHTML = jobCards(jobs, jobFilter, now);
  for (const b of document.querySelectorAll('[data-jfilter]')) b.classList.toggle('on', b.dataset.jfilter === jobFilter);
  const line = (name, src, maxH) => {
    const st = data.statuses.find((s) => s.source === src);
    const stale = staleText(st, now, maxH * 3600e3);
    return stale ? `${name}: ${stale}.` : `${name} ${formatSast(st.last_ok)}.`;
  };
  $('j-status').textContent = `${line('Job alerts read', 'job_alerts', 26)} ${line('Inbox checked', 'job_inbox', 3)} Both run on the PC, so they pause while it is off.`;
}

async function updateJob(key, fields, msg) {
  if (msg) msg.textContent = 'Saving…';
  const { error } = await sb.from('jobs').update(fields).eq('key', key);
  if (msg) msg.textContent = error ? `Not saved: ${error.message}` : 'Saved.';
  else if (error) alert(`Not saved: ${error.message}`);
  if (!error) { document.activeElement?.blur(); loadJobs(); }
}

function showProblem(message) {
  const p = $('problem');
  p.hidden = false;
  p.textContent = `Couldn't load the data (${message}). If the Supabase project is paused, restore it: `;
  const a = document.createElement('a');
  a.href = PROJECT_LINK; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'open the project';
  p.append(a);
}

function render() {
  const now = new Date();
  $('today').innerHTML = todayStrip(data.snapshots, data.kofi, now);
  $('totals').innerHTML = totalsStrip(data.totals);
  $('platforms').innerHTML = platformCards(data.snapshots, data.statuses, now);
  renderPosts();
  $('m-list').innerHTML = manualList(data.posts);
  $('accounts').innerHTML = accountsSection(data.accounts);
  filterAccounts();
  renderOutreach();
  $('updated').textContent = `Loaded ${now.toLocaleString('en-GB', { timeZone: 'Africa/Johannesburg' })}. The data itself updates every hour.`;
}

function renderOutreach() {
  const now = new Date();
  $('o-summary').innerHTML = outreachSummary(data.outreach, now);
  // Keep a half-typed note: don't redraw the cards while one of their fields has focus.
  if (!$('o-cards').contains(document.activeElement)) $('o-cards').innerHTML = outreachCards(data.outreach, outreachFilter, now);
  for (const b of document.querySelectorAll('[data-ofilter]')) b.classList.toggle('on', b.dataset.ofilter === outreachFilter);
  const st = data.statuses.find((s) => s.source === 'outreach');
  const stale = staleText(st, now, 26 * 3600e3);
  $('o-status').textContent = stale ? `Inbox check: ${stale}.` : st?.last_ok ? `Inbox last checked ${new Date(st.last_ok).toLocaleString('en-GB', { timeZone: 'Africa/Johannesburg' })}.` : '';
}

async function saveOutreach(e) {
  e.preventDefault();
  const form = e.target;
  const msg = form.querySelector('.o-msg');
  const video = form.video.value.trim();
  if (video && !/^https:\/\//i.test(video)) { msg.textContent = 'The link must start with https://'; return; }
  msg.textContent = 'Saving…';
  const { error } = await sb.from('outreach').update({ video_url: video || null, notes: form.notes.value.trim() || null }).eq('email', form.dataset.email);
  msg.textContent = error ? `Not saved: ${error.message}` : 'Saved.';
  if (!error) { document.activeElement?.blur(); load(); }
}

// Two views on one page: #outreach opens the tracker, anything else the dashboard (so a bookmark keeps its view).
function showView() {
  const view = location.hash === '#outreach' ? 'outreach' : location.hash === '#jobs' ? 'jobs' : 'dash';
  $('view-outreach').hidden = view !== 'outreach';
  $('view-jobs').hidden = view !== 'jobs';
  $('view-dash').hidden = view !== 'dash';
  for (const b of document.querySelectorAll('[data-view]')) b.classList.toggle('on', b.dataset.view === view);
}

function renderPosts() {
  $('posts').innerHTML = postsTable(data.posts, sortKey);
  for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => {
  history.replaceState(null, '', b.dataset.view === 'dash' ? location.pathname : `#${b.dataset.view}`);
  showView();
  scrollTo(0, 0);
});
window.addEventListener('hashchange', showView);
for (const b of document.querySelectorAll('[data-ofilter]')) b.addEventListener('click', () => { outreachFilter = b.dataset.ofilter; document.activeElement?.blur(); renderOutreach(); });
$('o-cards').addEventListener('submit', (e) => { if (e.target.matches('.o-form')) saveOutreach(e); });
for (const b of document.querySelectorAll('[data-sort]')) b.classList.toggle('on', b.dataset.sort === sortKey);
}

function filterAccounts() {
  const q = $('search').value.trim().toLowerCase();
  for (const a of document.querySelectorAll('.acct')) a.hidden = q !== '' && !a.dataset.search.includes(q);
  for (const g of document.querySelectorAll('.acct-group')) g.hidden = ![...g.querySelectorAll('.acct')].some((a) => !a.hidden);
}

let editing = null; // the {platform, post_id} being edited, so a changed link replaces the old entry

const EXTRA_NUMBERS = { 'm-reach': 'reach', 'm-impressions': 'impressions', 'm-engagement': 'engagement', 'm-follows': 'follows', 'm-3s': 'views_3s', 'm-1m': 'views_1m' };
const MANUAL_FIELDS = ['m-url', 'm-caption', 'm-date', 'm-views', 'm-likes', 'm-comments', 'm-distribution', 'm-watch', 'm-avgwatch', ...Object.keys(EXTRA_NUMBERS)];
function clearManual() {
  for (const id of MANUAL_FIELDS) $(id).value = ''; // "where" and the group name stay for the next post
  editing = null;
  $('m-save').textContent = 'Save';
}

async function saveManual(e) {
  e.preventDefault();
  const where = $('m-where').value;
  const group = $('m-group').value.trim();
  if (where === 'fb-group' && !group) { $('m-msg').textContent = 'Give the group a name.'; return; }
  const n = (id) => ($(id).value === '' ? null : Number($(id).value));
  const text = (id) => $(id).value.trim();
  const watch = parseDuration(text('m-watch')), avg = parseDuration(text('m-avgwatch')), dist = parseMultiplier(text('m-distribution'));
  if ((text('m-watch') && watch == null) || (text('m-avgwatch') && avg == null)) { $('m-msg').textContent = 'Write watch times like 10m 47s or 8s.'; return; }
  if (text('m-distribution') && dist == null) { $('m-msg').textContent = 'Write distribution like +0.6x.'; return; }
  const row = {
    platform: where === 'reddit' ? 'reddit' : `fb-group:${group}`,
    post_id: $('m-url').value.trim(),
    url: $('m-url').value.trim(),
    caption: $('m-caption').value.trim() || null,
    posted_at: $('m-date').value ? new Date($('m-date').value + 'T12:00:00+02:00').toISOString() : null,
    views: n('m-views'), likes: n('m-likes'), comments: n('m-comments'),
    ...Object.fromEntries(Object.entries(EXTRA_NUMBERS).map(([id, col]) => [col, n(id)])),
    distribution: dist, watch_seconds: watch, avg_watch_seconds: avg,
    origin: 'manual', updated_at: new Date().toISOString(),
  };
  const { error } = await sb.from('posts').upsert(row, { onConflict: 'platform,post_id' });
  if (error) { $('m-msg').textContent = `Not saved: ${error.message}`; return; }
  if (editing && (editing.platform !== row.platform || editing.post_id !== row.post_id)) {
    await sb.from('posts').delete().match({ platform: editing.platform, post_id: editing.post_id, origin: 'manual' });
  }
  $('m-msg').textContent = `Saved "${row.caption ?? row.url}". It is in "Your entries" below and in the Posts list. Add the next one.`;
  clearManual();
  load();
}

function editManual(p) {
  const group = p.platform.startsWith('fb-group:');
  $('m-where').value = group ? 'fb-group' : 'reddit';
  $('m-group-label').hidden = !group;
  $('m-group').value = group ? p.platform.slice(9) : '';
  $('m-url').value = p.post_id;
  $('m-caption').value = p.caption ?? '';
  $('m-date').value = p.posted_at ? new Date(Date.parse(p.posted_at) + 2 * 3600e3).toISOString().slice(0, 10) : '';
  $('m-views').value = p.views ?? '';
  $('m-likes').value = p.likes ?? '';
  $('m-comments').value = p.comments ?? '';
  for (const [id, col] of Object.entries(EXTRA_NUMBERS)) $(id).value = p[col] ?? '';
  $('m-distribution').value = p.distribution == null ? '' : formatMultiplier(p.distribution);
  $('m-watch').value = p.watch_seconds == null ? '' : formatDuration(p.watch_seconds);
  $('m-avgwatch').value = p.avg_watch_seconds == null ? '' : formatDuration(p.avg_watch_seconds);
  $('m-more').open = Object.values(EXTRA_NUMBERS).some((c) => p[c] != null) || p.watch_seconds != null;
  editing = { platform: p.platform, post_id: p.post_id };
  $('m-save').textContent = 'Save changes';
  $('m-msg').textContent = 'Editing: change the numbers and save.';
  $('m-url').scrollIntoView({ block: 'center' });
}

async function onManualList(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const p = manualPosts(data.posts)[Number(b.dataset.edit ?? b.dataset.delete)];
  if (!p) return;
  if (b.dataset.edit !== undefined) return editManual(p);
  if (!confirm(`Delete "${p.caption ?? p.post_id}"?`)) return;
  const { error } = await sb.from('posts').delete().match({ platform: p.platform, post_id: p.post_id, origin: 'manual' });
  $('m-msg').textContent = error ? `Not deleted: ${error.message}` : 'Deleted.';
  if (editing?.post_id === p.post_id) clearManual();
  load();
}

function showLogin() {
  $('login').hidden = false; $('app').hidden = true; $('nav').hidden = true;
}

let timer;
function showApp() {
  $('login').hidden = true; $('app').hidden = false; $('nav').hidden = false;
  showView();
  load();
  clearInterval(timer);
  timer = setInterval(load, 5 * 60e3);
}

$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('login-msg').textContent = 'Sending…';
  // shouldCreateUser false: the page never makes accounts for strangers.
  const { error } = await sb.auth.signInWithOtp({
    email: $('email').value.trim(),
    options: { emailRedirectTo: PAGE_URL, shouldCreateUser: false },
  });
  $('login-msg').textContent = error ? `That didn't work: ${error.message}` : 'Check your email and open the link.';
});
$('signout').addEventListener('click', () => sb.auth.signOut());
$('search').addEventListener('input', filterAccounts);
$('manual').addEventListener('submit', saveManual);
$('m-list').addEventListener('click', onManualList);
$('m-where').addEventListener('change', () => { $('m-group-label').hidden = $('m-where').value !== 'fb-group'; });
for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => {
  history.replaceState(null, '', b.dataset.view === 'dash' ? location.pathname : `#${b.dataset.view}`);
  showView();
  scrollTo(0, 0);
});
window.addEventListener('hashchange', showView);
for (const b of document.querySelectorAll('[data-ofilter]')) b.addEventListener('click', () => { outreachFilter = b.dataset.ofilter; document.activeElement?.blur(); renderOutreach(); });
$('o-cards').addEventListener('submit', (e) => { if (e.target.matches('.o-form')) saveOutreach(e); });
for (const b of document.querySelectorAll('[data-jfilter]')) b.addEventListener('click', () => { jobFilter = b.dataset.jfilter; document.activeElement?.blur(); renderJobs(); });
$('j-cards').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  const job = b && jobs?.find((j) => j.key === b.closest('.job')?.dataset.key);
  if (!job) return;
  if (b.dataset.jcopy !== undefined) {
    await navigator.clipboard.writeText(job.cover_note);
    b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy cover note'; }, 1500);
  } else if (b.dataset.jquick) {
    const st = b.dataset.jquick;
    updateJob(job.key, { status: st, ...(st === 'applied' && !job.applied_at ? { applied_at: todayIso() } : {}) });
  } else if (b.dataset.jdelete !== undefined && confirm(`Delete "${job.title}"?`)) {
    const { error } = await sb.from('jobs').delete().eq('key', job.key);
    if (error) alert(`Not deleted: ${error.message}`); else loadJobs();
  }
});
$('j-cards').addEventListener('submit', (e) => {
  if (!e.target.matches('.j-form')) return;
  e.preventDefault();
  const f = e.target, msg = f.querySelector('.o-msg');
  const contact = f.contact_email.value.trim().toLowerCase();
  if (contact && !CONTACT.test(contact)) { msg.textContent = 'Contact: an email address, or @company.com'; return; }
  const status = f.status.value;
  updateJob(f.closest('.job').dataset.key, {
    status,
    applied_at: f.applied_at.value || (['applied', 'interview', 'offer'].includes(status) ? todayIso() : null),
    contact_email: contact || null, next_step: f.next_step.value.trim() || null,
    next_date: f.next_date.value || null, notes: f.notes.value.trim() || null,
  }, msg);
});
$('j-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, msg = $('j-add-msg');
  const url = f.url.value.trim(), contact = f.contact_email.value.trim().toLowerCase();
  if (contact && !CONTACT.test(contact)) { msg.textContent = 'Contact: an email address, or @company.com'; return; }
  msg.textContent = 'Adding…';
  const { error } = await sb.from('jobs').insert({
    key: jobKey(f.title.value, f.company.value), title: f.title.value.trim(), company: f.company.value.trim() || null,
    location: f.location.value.trim() || null, links: url ? [{ site: new URL(url).hostname.replace(/^www\./, ''), url }] : [],
    contact_email: contact || null, origin: 'manual', status: 'saved', first_seen: todayIso(),
  });
  msg.textContent = error ? (error.code === '23505' ? 'That job is already on the list.' : `Not added: ${error.message}`) : 'Added.';
  if (!error) { f.reset(); jobFilter = 'review'; loadJobs(); }
});
for (const b of document.querySelectorAll('[data-sort]')) b.addEventListener('click', () => { sortKey = b.dataset.sort; renderPosts(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('app').hidden) load(); });

sb.auth.onAuthStateChange((_event, session) => (session ? showApp() : showLogin()));
