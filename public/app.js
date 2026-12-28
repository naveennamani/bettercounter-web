const cfg = window.BETTERCOUNTER_CONFIG || {};
const configured = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_KEY &&
  !cfg.SUPABASE_URL.includes('YOUR-PROJECT') && !cfg.SUPABASE_KEY.includes('YOUR_SUPABASE'));
let supabase;

const COLORS = ['#e6e1d8','#ef6c6c','#f59e0b','#eab308','#65a30d','#22c55e','#14b8a6','#38bdf8','#8b5cf6','#ec4899'];
const INTERVALS = ['hour','day','week','month','year','lifetime'];
const CHART_INTERVALS = ['hour','day','week','month','year'];
const state = {
  user: null,
  counters: [],
  entries: new Map(),
  selectedId: null,
  chartInterval: null,
  chartAnchor: new Date(),
  averageMode: localStorage.getItem('bettercounter.averageMode') || 'first_last',
  showMinus: localStorage.getItem('bettercounter.showMinus') !== 'false',
  search: '',
  saving: false
};

const $ = (id) => document.getElementById(id);
const els = {
  authGate: $('authGate'), appShell: $('appShell'), googleLogin: $('googleLogin'), emailAuthForm: $('emailAuthForm'), authEmail: $('authEmail'), authPassword: $('authPassword'), emailLogin: $('emailLogin'), signupButton: $('signupButton'), resetPasswordButton: $('resetPasswordButton'), authStatus: $('authStatus'), authError: $('authError'), configHint: $('configHint'),
  counterList: $('counterList'), emptyState: $('emptyState'), emptyAddButton: $('emptyAddButton'), fab: $('fab'),
  searchButton: $('searchButton'), menuButton: $('menuButton'), userMenu: $('userMenu'), userIdentity: $('userIdentity'),
  showMinusButton: $('showMinusButton'), minusToggle: $('minusToggle'), averageModeButton: $('averageModeButton'), exportButton: $('exportButton'), importInput: $('importInput'), signOutButton: $('signOutButton'),
  searchBar: $('searchBar'), searchInput: $('searchInput'), clearSearch: $('clearSearch'), toast: $('toast'),
  detailsPanel: $('detailsPanel'), closeDetails: $('closeDetails'), detailsTitle: $('detailsTitle'), detailsSubtitle: $('detailsSubtitle'), editCounterButton: $('editCounterButton'),
  prevChart: $('prevChart'), nextChart: $('nextChart'), chartTitleButton: $('chartTitleButton'), chartInterval: $('chartInterval'), chart: $('chart'), chartEmpty: $('chartEmpty'),
  periodCount: $('periodCount'), totalCount: $('totalCount'), periodAverage: $('periodAverage'), lifetimeAverage: $('lifetimeAverage'), goalStatCard: $('goalStatCard'), goalStats: $('goalStats'),
  resetCounterButton: $('resetCounterButton'), deleteCounterButton: $('deleteCounterButton'),
  dialogTitle: $('dialogTitle'), counterDialog: $('counterDialog'), counterForm: $('counterForm'), counterId: $('counterId'), counterName: $('counterName'), counterInterval: $('counterInterval'), counterGoal: $('counterGoal'), colorPicker: $('colorPicker'), counterFormError: $('counterFormError'), deleteFromDialog: $('deleteFromDialog'), closeDialog: $('closeDialog'), cancelDialog: $('cancelDialog'),
  confirmDialog: $('confirmDialog'), confirmTitle: $('confirmTitle'), confirmText: $('confirmText'), confirmCancel: $('confirmCancel'), confirmOk: $('confirmOk')
};

let toastTimer;
let confirmResolver = null;

function escapeHtml(s) {
  return String(s).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2400);
}

function showConfirm(title, text, okText = 'Confirm') {
  els.confirmTitle.textContent = title;
  els.confirmText.textContent = text;
  els.confirmOk.textContent = okText;
  els.confirmDialog.showModal();
  return new Promise(resolve => { confirmResolver = resolve; });
}

const recoveryKey = 'bettercounter.recovery:' + cfg.SUPABASE_URL;
const redirectTo = location.origin + location.pathname;
const callback = new URLSearchParams(location.hash.slice(1));
let recoveryToken = callback.get('type') === 'recovery' ? callback.get('access_token') : null;
let callbackError = callback.has('error') || callback.has('error_code') ||
  new URLSearchParams(location.search).has('error');
let authMode = 'login';
let busy = false;

function showAuthError(message = '') {
  els.authStatus.classList.add('hidden');
  els.authError.textContent = message;
  els.authError.classList.toggle('hidden', !message);
}

function showInfo(message) {
  showAuthError();
  els.authStatus.textContent = message;
  els.authStatus.classList.remove('hidden');
}

function authModeView(mode) {
  authMode = mode;
  const signIn = mode === 'login';
  const forgot = mode === 'forgot';
  const change = mode === 'change';
  const recover = mode === 'recover';
  const signup = mode === 'signup';
  const newPassword = signup || change || recover;
  const title = {login:'Sign in', signup:'Create account', forgot:'Reset password',
    recover:'Set a new password', change:'Change password'};
  const intro = {login:'Keep your counters in sync across devices.',
    signup:'Use an email address you can verify.',
    forgot:'Enter your email to receive a reset link.',
    recover:'Choose a new password for your account.',
    change:'Choose a new password for your account.'};
  showAuthError();
  $('authTitle').textContent = title[mode];
  $('authIntro').textContent = intro[mode];
  $('socialLogin').classList.toggle('hidden', !signIn);
  $('emailRow').classList.toggle('hidden', change || recover);
  $('passwordRow').classList.toggle('hidden', forgot);
  $('confirmRow').classList.toggle('hidden', !newPassword);
  els.authEmail.disabled = change || recover;
  els.authPassword.disabled = forgot;
  els.authPassword.value = '';
  els.authPassword.minLength = newPassword ? 8 : 1;
  els.authPassword.autocomplete = newPassword ? 'new-password' : 'current-password';
  els.authPassword.placeholder = newPassword ? 'At least 8 characters' : 'Enter your password';
  $('passwordLabel').textContent = change || recover ? 'New password' : 'Password';
  $('authConfirm').disabled = !newPassword;
  $('authConfirm').required = newPassword;
  $('authConfirm').value = '';
  els.emailLogin.textContent = forgot ? 'Send reset link' : signIn ? 'Sign in with email'
    : signup ? 'Create account' : 'Save password';
  els.resetPasswordButton.classList.toggle('hidden', !signIn);
  $('accountQuestion').textContent = signIn ? 'New here?' : signup ? 'Already registered?' : '';
  els.signupButton.textContent = signIn ? 'Create account' : change ? 'Cancel'
    : recover ? 'Cancel and sign out' : 'Back to sign in';
}

function setAuthBusy(value) {
  busy = value;
  els.emailAuthForm.setAttribute('aria-busy', String(value));
  for (const button of els.authGate.querySelectorAll('button')) button.disabled = value;
}

async function submitAuth(event, google = false) {
  event.preventDefault();
  if (!supabase || busy) return;
  const email = els.authEmail.value.trim();
  const password = els.authPassword.value;
  const mode = google ? 'google' : authMode;
  if (!['forgot','login','google'].includes(mode) && $('authConfirm').value !== password) {
    showAuthError('The passwords do not match.');
    $('authConfirm').focus();
    return;
  }
  setAuthBusy(true);
  showAuthError();
  try {
    if (mode === 'google') {
      const {error} = await supabase.auth.signInWithOAuth({provider:'google', options:{redirectTo}});
      if (error) throw error;
    } else if (mode === 'signup') {
      const {data, error} = await supabase.auth.signUp({email, password, options:{emailRedirectTo:redirectTo}});
      if (error) throw error;
      if (!data.session) {
        authModeView('login');
        showInfo('Check your inbox for a confirmation link. If you already have an account, sign in instead.');
      }
    } else if (mode === 'forgot') {
      const {error} = await supabase.auth.resetPasswordForEmail(email, {redirectTo});
      if (error) throw error;
      authModeView('login');
      showInfo('If an account exists for that address, you’ll get an email with a reset link.');
    } else if (mode === 'recover' || mode === 'change') {
      const {error} = await supabase.auth.updateUser({password});
      if (error) throw error;
      sessionStorage.removeItem(recoveryKey);
      authModeView('login');
      setAuthenticated(state.user);
      showToast('Password updated');
    } else {
      const {error} = await supabase.auth.signInWithPassword({email, password});
      if (error) throw error;
    }
  } catch (e) {
    const message = e.code === 'invalid_credentials' ? 'Incorrect email or password.' : e.message;
    showAuthError(message || 'Could not reach Supabase. Please try again.');
  } finally {
    setAuthBusy(false);
  }
}

async function signOut() {
  if (!supabase) return;
  setAuthBusy(true);
  try {
    const { error } = await supabase.auth.signOut({scope:'local'});
    if (error) throw error;
  } catch (e) {
    if (state.user && authMode === 'login') showToast('Could not sign out. Please try again.');
    else showAuthError('Could not sign out. Please try again.');
  } finally {
    setAuthBusy(false);
  }
}

function accountAction() {
  if (authMode === 'recover') return signOut();
  if (authMode === 'change') {
    authModeView('login');
    return setAuthenticated(state.user);
  }
  authModeView(authMode === 'login' ? 'signup' : 'login');
}

function passwordView(mode) {
  els.userMenu.classList.add('hidden');
  els.appShell.classList.add('hidden');
  els.authGate.classList.remove('hidden');
  authModeView(mode);
  $('authIntro').textContent = 'Choose a new password for ' + (state.user.email || 'your account') + '.';
  els.authPassword.focus();
}

// Read all rows even when the Data API response limit is lower than the history size.
async function readRows(table, columns, sort, owner) {
  const rows = [];
  const pageSize = 500;
  while (state.user?.id === owner.id) {
    const query = supabase.from(table).select(columns, {count:'exact'}).eq('user_id', owner.id);
    for (const key of sort) query.order(key, {ascending:true});
    const {data, count, error} = await query.range(rows.length, rows.length + pageSize - 1);
    if (error) throw error;
    if (!data?.length) break;
    rows.push(...data);
    if (count != null ? rows.length >= count : data.length < pageSize) break;
  }
  return rows;
}

async function loadData(owner = state.user) {
  const [counters, entries] = await Promise.all([
    readRows('counters', '*', ['position', 'created_at', 'id'], owner),
    readRows('entries', 'id,counter_id,occurred_at', ['occurred_at', 'id'], owner)
  ]);
  if (state.user?.id !== owner.id) return;
  state.loaded = true;
  state.counters = (counters || []).map(normalizeCounter);
  state.entries = new Map(state.counters.map(c => [c.id, []]));
  for (const e of entries || []) {
    if (state.entries.has(e.counter_id)) state.entries.get(e.counter_id).push({ id: e.id, occurred_at: new Date(e.occurred_at) });
  }
  renderList();
}

function normalizeCounter(c) {
  return { id: c.id, name: c.name, interval: c.interval, goal: Number(c.goal || 0), color: c.color || COLORS[0], position: c.position ?? 0, created_at: c.created_at };
}

async function saveCounter(payload) {
  if (state.saving) return;
  state.saving = true;
  try {
    if (payload.id) {
      const { data, error } = await supabase.from('counters').update({ name: payload.name, interval: payload.interval, goal: payload.goal, color: payload.color }).eq('id', payload.id).select().single();
      if (error) throw error;
      const ix = state.counters.findIndex(c => c.id === payload.id);
      if (ix >= 0) state.counters[ix] = normalizeCounter(data);
      showToast('Counter updated');
    } else {
      const position = state.counters.length;
      const { data, error } = await supabase.from('counters').insert({ user_id: state.user.id, name: payload.name, interval: payload.interval, goal: payload.goal, color: payload.color, position }).select().single();
      if (error) throw error;
      const c = normalizeCounter(data);
      state.counters.push(c);
      state.entries.set(c.id, []);
      showToast('Counter added');
    }
    renderList();
    closeCounterDialog();
  } catch (e) {
    els.counterFormError.textContent = e.message || 'Could not save counter.';
    els.counterFormError.classList.remove('hidden');
  } finally {
    state.saving = false;
  }
}

async function updateCounterPosition(id, position) {
  const counter = state.counters.find(c => c.id === id);
  if (!counter) return;
  try {
    const { error } = await supabase.from('counters').update({ position }).eq('id', id);
    if (error) throw error;
    counter.position = position;
  } catch (e) {
    showToast(e.message || 'Could not reorder counter');
  }
}

async function addEntry(counter, date = new Date()) {
  try {
    const { data, error } = await supabase.from('entries').insert({ user_id: state.user.id, counter_id: counter.id, occurred_at: date.toISOString() }).select('id,counter_id,occurred_at').single();
    if (error) throw error;
    state.entries.get(counter.id).push({ id: data.id, occurred_at: new Date(data.occurred_at) });
    state.entries.get(counter.id).sort((a,b) => a.occurred_at - b.occurred_at);
    renderList();
    if (state.selectedId === counter.id) renderDetails();
  } catch (e) {
    showToast(e.message || 'Could not increase counter');
  }
}

async function decrementEntry(counter) {
  const list = state.entries.get(counter.id) || [];
  const last = list.at(-1);
  if (!last) return;
  try {
    const { error } = await supabase.from('entries').delete().eq('id', last.id);
    if (error) throw error;
    list.pop();
    renderList();
    if (state.selectedId === counter.id) renderDetails();
  } catch (e) {
    showToast(e.message || 'Could not decrease counter');
  }
}

async function deleteCounter(counter, resetOnly = false) {
  try {
    if (resetOnly) {
      const { error } = await supabase.from('entries').delete().eq('counter_id', counter.id);
      if (error) throw error;
      state.entries.set(counter.id, []);
      showToast('Counter reset');
    } else {
      const { error } = await supabase.from('counters').delete().eq('id', counter.id);
      if (error) throw error;
      state.counters = state.counters.filter(c => c.id !== counter.id);
      state.entries.delete(counter.id);
      if (state.selectedId === counter.id) closeDetails();
      showToast('Counter deleted');
    }
    renderList();
    if (state.selectedId === counter.id) renderDetails();
  } catch (e) {
    showToast(e.message || 'Could not change counter');
  }
}

function startOfInterval(date, interval) {
  const d = new Date(date);
  if (interval === 'hour') d.setMinutes(0,0,0);
  else if (interval === 'day') d.setHours(0,0,0,0);
  else if (interval === 'week') {
    d.setHours(0,0,0,0);
    const day = d.getDay(); // Sunday=0
    const delta = (day + 6) % 7; // Monday start
    d.setDate(d.getDate() - delta);
  } else if (interval === 'month') {
    d.setDate(1); d.setHours(0,0,0,0);
  } else if (interval === 'year') {
    d.setMonth(0,1); d.setHours(0,0,0,0);
  }
  return d;
}

function addInterval(date, interval, amount = 1) {
  const d = new Date(date);
  if (interval === 'hour') d.setHours(d.getHours() + amount);
  else if (interval === 'day') d.setDate(d.getDate() + amount);
  else if (interval === 'week') d.setDate(d.getDate() + amount * 7);
  else if (interval === 'month') d.setMonth(d.getMonth() + amount);
  else if (interval === 'year') d.setFullYear(d.getFullYear() + amount);
  return d;
}

function elapsedUnits(start, end, interval) {
  const ms = Math.max(0, end - start);
  const per = interval === 'hour' ? 3600000 : 86400000;
  if (interval === 'hour' || interval === 'day') return Math.max(1, ms / per);
  if (interval === 'week') return Math.max(1, ms / (per * 7));
  if (interval === 'month') return Math.max(1, monthFraction(start, end));
  return Math.max(1, end.getFullYear() - start.getFullYear() || 1);
}

function monthFraction(a,b) {
  return Math.max(1, (b - a) / (86400000 * 30.4375));
}

function currentCount(counter) {
  const list = state.entries.get(counter.id) || [];
  const now = new Date();
  if (counter.interval === 'lifetime') return list.length;
  const start = startOfInterval(now, counter.interval);
  const end = addInterval(start, counter.interval);
  return list.filter(e => e.occurred_at >= start && e.occurred_at < end).length;
}

function formatRelative(date) {
  if (!date) return 'Never';
  const delta = Date.now() - date.getTime();
  if (delta < 0) return 'In ' + formatDuration(-delta);
  if (delta < 45000) return 'Just now';
  return formatDuration(delta) + ' ago';
}

function formatDuration(ms) {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours < 24) return `${hours}h ${mins}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h ${mins}m`;
}

function formatPeriodTitle(anchor, interval) {
  const d = startOfInterval(anchor, interval);
  if (interval === 'hour') return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  if (interval === 'day') return d.toLocaleDateString(undefined, { dateStyle: 'full' });
  if (interval === 'week') return `${d.toLocaleDateString(undefined,{month:'short',day:'numeric'})} – ${addInterval(d,'day',6).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}`;
  if (interval === 'month') return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  return d.toLocaleDateString(undefined, { year: 'numeric' });
}

function chartBuckets(entries, anchor, interval) {
  const start = startOfInterval(anchor, interval);
  const end = addInterval(start, interval);
  let bucketCount = 0;
  if (interval === 'hour') bucketCount = 60;
  else if (interval === 'day') bucketCount = 24;
  else if (interval === 'week') bucketCount = 7;
  else if (interval === 'month') bucketCount = new Date(start.getFullYear(), start.getMonth()+1, 0).getDate();
  else bucketCount = 12;
  const buckets = Array(bucketCount).fill(0);
  for (const e of entries) {
    const t = e.occurred_at;
    if (t < start || t >= end) continue;
    let i;
    if (interval === 'hour') i = t.getMinutes();
    else if (interval === 'day') i = t.getHours();
    else if (interval === 'week') i = (t.getDay()+6)%7;
    else if (interval === 'month') i = t.getDate()-1;
    else i = t.getMonth();
    if (i >= 0 && i < buckets.length) buckets[i]++;
  }
  return { start, end, buckets };
}

function formatAvg(value, unit) {
  if (!Number.isFinite(value) || value <= 0) return 'N/A';
  const label = value > 1 ? `${value.toFixed(2)} times/${unit}` : `every ${(1/value).toFixed(2)} ${unit}s`;
  return label;
}

function average(entries, start, end, mode, unitInterval) {
  if (!entries.length) return null;
  let a = start, b = end;
  if (mode === 'first_last') {
    a = Math.max(start.getTime(), entries[0].occurred_at.getTime());
    b = Math.min(end.getTime(), entries.at(-1).occurred_at.getTime());
    a = new Date(a); b = new Date(b);
    if (entries.length <= 1 || b <= a) return null;
    const numerator = entries.length - 1;
    return numerator / elapsedUnits(a,b,unitInterval);
  }
  a = start; b = new Date(Math.min(Date.now(), end.getTime()));
  return entries.length / elapsedUnits(a,b,unitInterval);
}

function goalReachedPercentage(counter, displayInterval, entries, rangeStart, rangeEnd) {
  if (!counter.goal || counter.interval === 'lifetime' || displayInterval === counter.interval || INTERVALS.indexOf(displayInterval) < INTERVALS.indexOf(counter.interval)) return null;
  const periods = [];
  let p = startOfInterval(rangeStart, counter.interval);
  while (p < rangeEnd) {
    const q = addInterval(p, counter.interval);
    const n = entries.filter(e => e.occurred_at >= p && e.occurred_at < q).length;
    periods.push(n >= counter.goal);
    p = q;
  }
  if (!periods.length) return null;
  return 100 * periods.filter(Boolean).length / periods.length;
}

function renderList() {
  const q = state.search.trim().toLowerCase();
  const list = state.counters.filter(c => !q || c.name.toLowerCase().includes(q));
  els.counterList.innerHTML = '';
  els.emptyState.classList.toggle('hidden', state.counters.length > 0 || q.length > 0);
  if (!list.length && q) {
    const p = document.createElement('p'); p.className='muted no-results'; p.textContent='No counters match your filter.'; els.counterList.appendChild(p); return;
  }
  list.forEach((counter, index) => els.counterList.appendChild(renderCounter(counter, index)));
  updateFab();
}

function renderCounter(counter) {
  const row = document.createElement('article');
  row.className = 'counter-row';
  row.draggable = !state.search.trim();
  row.dataset.id = counter.id;
  row.style.setProperty('--counter-color', counter.color);
  const entries = state.entries.get(counter.id) || [];
  const last = entries.at(-1)?.occurred_at;
  const count = currentCount(counter);
  const goalMet = counter.goal > 0 && count >= counter.goal;
  row.innerHTML = `
    <div class="counter-side minus-side ${state.showMinus ? '' : 'hidden'}"><button class="counter-button minus" aria-label="Decrease ${escapeHtml(counter.name)}">−</button></div>
    <div class="counter-main">
      <div class="counter-name">${escapeHtml(counter.name)}</div>
      <div class="counter-count ${goalMet ? 'goal-met' : ''}">${count}${counter.goal ? `<span class="goal-suffix">/${counter.goal}</span>` : ''}${goalMet ? '<span class="check">✓</span>' : ''}</div>
      <div class="counter-meta"><span class="dot"></span>${formatRelative(last)}</div>
    </div>
    <div class="counter-side plus-side"><button class="counter-button plus" aria-label="Increase ${escapeHtml(counter.name)}">+</button></div>`;
  row.addEventListener('click', e => {
    if (e.target.closest('button')) return;
    openDetails(counter.id);
  });
  const details = row.querySelector('.counter-main');
  details.setAttribute('role','button');
  details.tabIndex = 0;
  details.setAttribute('aria-label', `View history for ${counter.name}: ${count}${counter.goal ? ' of ' + counter.goal : ''}`);
  details.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openDetails(counter.id);
    }
  });
  row.querySelector('.plus').addEventListener('click', () => addEntry(counter));
  row.querySelector('.minus')?.addEventListener('click', async () => {
    if (!entries.length) return;
    await decrementEntry(counter);
  });
  row.addEventListener('dragstart', () => row.classList.add('dragging'));
  row.addEventListener('dragend', async () => { row.classList.remove('dragging'); await persistOrder(); });
  row.addEventListener('dragover', e => {
    e.preventDefault();
    const dragging = els.counterList.querySelector('.dragging');
    if (!dragging || dragging === row) return;
    const box = row.getBoundingClientRect();
    const after = e.clientY > box.top + box.height / 2;
    if (after) row.after(dragging); else row.before(dragging);
  });
  return row;
}

async function persistOrder() {
  const ids = [...els.counterList.querySelectorAll('.counter-row')].map(x => x.dataset.id);
  const ordered = ids.map(id => state.counters.find(c => c.id === id)).filter(Boolean);
  state.counters = ordered;
  for (let i=0;i<ordered.length;i++) { ordered[i].position=i; await updateCounterPosition(ordered[i].id,i); }
}

function updateFab() { els.fab.title = state.selectedId ? 'Add counter' : 'Add counter'; }

function openDetails(id) {
  state.selectedId = id;
  const counter = state.counters.find(c => c.id === id);
  if (!counter) return;
  if (!state.chartInterval) state.chartInterval = counter.interval === 'lifetime' ? 'year' : counter.interval;
  els.chartInterval.value = CHART_INTERVALS.includes(state.chartInterval) ? state.chartInterval : 'year';
  state.chartAnchor = new Date();
  els.detailsPanel.classList.remove('hidden');
  renderDetails();
  els.closeDetails.focus({preventScroll:true});
}

function renderDetails() {
  const counter = state.counters.find(c => c.id === state.selectedId);
  if (!counter) return;
  const entries = state.entries.get(counter.id) || [];
  const last = entries.at(-1)?.occurred_at;
  els.detailsTitle.textContent = counter.name;
  els.detailsSubtitle.textContent = `${intervalLabel(counter.interval)}${counter.goal ? ` • goal ${counter.goal}` : ''} • ${entries.length} total`;
  els.chartInterval.value = state.chartInterval;
  els.chartTitleButton.textContent = formatPeriodTitle(state.chartAnchor, state.chartInterval);

  const { start, end, buckets } = chartBuckets(entries, state.chartAnchor, state.chartInterval);
  const inPeriod = entries.filter(e=>e.occurred_at>=start && e.occurred_at<end).length;
  els.periodCount.textContent = inPeriod;
  els.totalCount.textContent = entries.length;
  els.periodAverage.textContent = formatAvg(average(entries,start,end,state.averageMode, counter.interval === 'day' || counter.interval === 'hour' ? 'hour' : 'day'), counter.interval === 'day' || counter.interval === 'hour' ? 'hour' : 'day');
  if (entries.length) {
    const first = entries[0].occurred_at;
    const endForLife = state.averageMode === 'first_now' ? new Date() : entries.at(-1).occurred_at;
    const avg = average(entries, first, endForLife, state.averageMode, counter.interval === 'day' ? 'hour' : 'day');
    els.lifetimeAverage.textContent = formatAvg(avg, counter.interval === 'day' ? 'hour' : 'day');
  } else els.lifetimeAverage.textContent = 'N/A';

  const goalPct = goalReachedPercentage(counter, state.chartInterval, entries, start, end);
  els.goalStatCard.classList.toggle('hidden', goalPct == null);
  if (goalPct != null) els.goalStats.textContent = `${goalPct.toFixed(1)}% of periods met goal`;
  drawChart(counter, buckets);
  if (last) els.detailsSubtitle.title = last.toLocaleString();
}

function drawChart(counter, buckets) {
  const svg = els.chart;
  const width = 900, height = 300, pad = {l:42,r:16,t:20,b:30};
  svg.innerHTML = '';
  const max = Math.max(1, ...buckets);
  const innerW = width-pad.l-pad.r, innerH = height-pad.t-pad.b;
  const step = innerW / buckets.length;
  const gap = Math.max(2, step * 0.18);
  const barW = Math.max(2, step - gap);
  if (buckets.every(v=>v===0)) els.chartEmpty.classList.remove('hidden'); else els.chartEmpty.classList.add('hidden');
  const axis = document.createElementNS('http://www.w3.org/2000/svg','line');
  axis.setAttribute('x1',pad.l); axis.setAttribute('x2',width-pad.r); axis.setAttribute('y1',height-pad.b); axis.setAttribute('y2',height-pad.b); axis.setAttribute('class','chart-axis'); svg.appendChild(axis);
  const color = counter.color || COLORS[0];
  buckets.forEach((v,i)=>{
    const h = (v/max)*innerH;
    const rect = document.createElementNS('http://www.w3.org/2000/svg','rect');
    rect.setAttribute('x',pad.l+i*step+gap/2); rect.setAttribute('y',pad.t+innerH-h); rect.setAttribute('width',barW); rect.setAttribute('height',Math.max(1,h)); rect.setAttribute('rx','3'); rect.setAttribute('fill',color); rect.setAttribute('opacity','0.9');
    const title = document.createElementNS('http://www.w3.org/2000/svg','title'); title.textContent = `${v} ${v===1?'entry':'entries'}`; rect.appendChild(title); svg.appendChild(rect);
  });
  if (counter.goal && CHART_INTERVALS.indexOf(state.chartInterval) > INTERVALS.indexOf(counter.interval)) {
    const base = computeGoalLine(counter);
    if (base) {
      const y = pad.t+innerH-(Math.min(base,max)/max)*innerH;
      const line = document.createElementNS('http://www.w3.org/2000/svg','line'); line.setAttribute('x1',pad.l);line.setAttribute('x2',width-pad.r);line.setAttribute('y1',y);line.setAttribute('y2',y);line.setAttribute('class','goal-line'); svg.appendChild(line);
    }
  }
}

function computeGoalLine(counter) {
  const rank = {hour:0,day:1,week:2,month:3,year:4,lifetime:5};
  if (!counter.goal || rank[state.chartInterval] <= rank[counter.interval]) return null;
  const a = counter.interval, b = state.chartInterval, g = counter.goal;
  if (a==='hour'&&b==='day') return g*24;
  if (a==='hour'&&b==='week') return g*24*7;
  if (a==='hour'&&b==='month') return g*24*30;
  if (a==='hour'&&b==='year') return g*24*365;
  if (a==='day'&&b==='week') return g;
  if (a==='day'&&b==='month') return g;
  if (a==='day'&&b==='year') return g*30;
  if (a==='week'&&b==='month') return g/4.3;
  if (a==='week'&&b==='year') return g*4.3;
  if (a==='month'&&b==='year') return g;
  return null;
}

function closeDetails() {
  const id = state.selectedId;
  state.selectedId = null;
  els.detailsPanel.classList.add('hidden');
  const trigger = [...els.counterList.children].find(row => row.dataset.id === id);
  trigger?.querySelector('.counter-main')?.focus({preventScroll:true});
}

function openCounterDialog(counter = null) {
  els.counterForm.reset();
  els.counterFormError.classList.add('hidden');
  els.counterId.value = counter?.id || '';
  els.dialogTitle.textContent = counter ? 'Edit counter' : 'Add counter';
  els.counterName.value = counter?.name || '';
  els.counterInterval.value = counter?.interval || 'lifetime';
  els.counterGoal.value = counter?.goal || '';
  renderColorPicker(counter?.color || COLORS[0]);
  els.deleteFromDialog.classList.toggle('hidden', !counter);
  els.counterDialog.showModal();
  setTimeout(()=>els.counterName.focus(), 60);
}

function closeCounterDialog() { els.counterDialog.close(); }

function renderColorPicker(selected) {
  els.colorPicker.innerHTML = '';
  for (const color of COLORS) {
    const b = document.createElement('button'); b.type='button'; b.className='color-swatch'; b.style.background=color; b.dataset.color=color; b.setAttribute('aria-label',color); b.classList.toggle('selected', color===selected); b.addEventListener('click',()=>{
      els.colorPicker.querySelectorAll('.color-swatch').forEach(x=>x.classList.remove('selected')); b.classList.add('selected');
    }); els.colorPicker.appendChild(b);
  }
}

function intervalLabel(i) { return ({hour:'Hourly',day:'Daily',week:'Weekly',month:'Monthly',year:'Yearly',lifetime:'Lifetime'})[i] || i; }

function updateMenu() {
  els.userIdentity.textContent = state.user?.email || state.user?.user_metadata?.full_name || 'Signed in';
  els.minusToggle.classList.toggle('on', state.showMinus);
  els.averageModeButton.textContent = `Average: ${state.averageMode === 'first_last' ? 'first → last' : 'first → now'}`;
}

function setAuthenticated(user) {
  const changed = state.user?.id !== user.id;
  state.user = user;
  els.authGate.classList.add('hidden');
  els.appShell.classList.remove('hidden');
  els.emailAuthForm.reset();
  updateMenu();
  if (changed || !state.loaded) {
    const owner = user;
    // Run database calls outside the Auth callback, after its internal lock is released.
    setTimeout(() => {
      if (state.user?.id !== owner.id) return;
      loadData(owner).catch(e => showToast(e.message || 'Could not load counters'));
    }, 0);
  }
}

function setSignedOut() {
  els.searchBar.classList.add('hidden');
  state.user = null;
  state.loaded = false;
  state.counters = [];
  state.entries.clear();
  state.selectedId = null;
  state.search = '';
  state.chartInterval = null;
  els.counterForm.reset();
  els.counterDialog.close();
  els.confirmDialog.close();
  confirmResolver?.(false);
  confirmResolver = null;
  els.appShell.classList.add('hidden');
  els.authGate.classList.remove('hidden');
  els.detailsPanel.classList.add('hidden');
  els.userMenu.classList.add('hidden');
  els.searchInput.value = '';
  els.counterList.replaceChildren();
  els.userIdentity.textContent = '';
  els.detailsTitle.textContent = '';
  els.detailsSubtitle.textContent = '';
  els.chart.replaceChildren();
  els.emailAuthForm.reset();
  authModeView('login');
  els.authEmail.value = '';
}

function handleSession(event, session) {
  if (event === 'INITIAL_SESSION') setAuthBusy(false);
  if (callbackError) {
    callbackError = false;
    history.replaceState(null, '', location.pathname);
    if (session?.user) showToast('The link failed. You are still signed in.');
    else showAuthError('The link is invalid or expired. Please try again.');
  }
  if (!session?.user) {
    if (event === 'SIGNED_OUT' || state.user) {
      const expired = authMode === 'recover';
      sessionStorage.removeItem(recoveryKey);
      setSignedOut();
      if (expired) showInfo('Signed out. Request a fresh link to reset your password.');
    }
    if (recoveryToken) {
      recoveryToken = null;
      history.replaceState(null, '', location.pathname);
      showAuthError('This reset link is no longer valid. Request a new one.');
    }
    return;
  }
  if (location.href.endsWith('#')) history.replaceState(null, '', location.pathname + location.search);
  const user = session.user;
  const recover = event === 'PASSWORD_RECOVERY' ||
    (recoveryToken && recoveryToken === session.access_token) ||
    sessionStorage.getItem(recoveryKey) === user.id;
  recoveryToken = null;
  if (state.user && state.user.id !== user.id) setSignedOut();
  if (recover) {
    sessionStorage.setItem(recoveryKey, user.id);
    state.user = user;
    if (authMode !== 'recover') passwordView('recover');
    return;
  }
  if (authMode === 'change') return;
  if (state.user?.id === user.id && !els.appShell.classList.contains('hidden')) {
    state.user = user;
    updateMenu();
    return;
  }
  sessionStorage.removeItem(recoveryKey);
  setAuthenticated(user);
}

async function exportCsv() {
  const lines = [];
  for (const c of state.counters) {
    const entries = (state.entries.get(c.id)||[]).map(e=>e.occurred_at.getTime());
    lines.push([c.name, ...entries].join(','));
  }
  const blob = new Blob([lines.join('\n')+'\n'], {type:'text/csv'});
  const a = document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='bettercounter-export.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  showToast(`Exported ${state.counters.length} counter${state.counters.length===1?'':'s'}`);
}

async function importCsv(file) {
  const text = await file.text();
  const parsed = [];
  try {
    for (const raw of text.split(/\r?\n/)) {
      if (!raw.trim()) continue;
      const parts = raw.split(',');
      const nameParts=[]; const dates=[]; let sawTimestamp=false;
      for (const part of parts) {
        const n=Number(part);
        if (!sawTimestamp && Number.isInteger(n) && n >= 100000000000) sawTimestamp=true;
        if (sawTimestamp) dates.push(n); else nameParts.push(part);
      }
      parsed.push({name:nameParts.join(','),dates});
    }
    const imported = [];
    for (const row of parsed) {
      if (!row.name.trim()) continue;
      let counter = state.counters.find(c=>c.name===row.name.trim());
      if (!counter) { await saveCounter({name:row.name.trim(),interval:'lifetime',goal:0,color:COLORS[0]}); counter = state.counters.at(-1); }
      const rows = row.dates.filter(Number.isFinite).map(ts=>({user_id:state.user.id,counter_id:counter.id,occurred_at:new Date(ts).toISOString()}));
      if(rows.length){const {data,error}=await supabase.from('entries').insert(rows).select('id,counter_id,occurred_at');if(error)throw error;state.entries.get(counter.id).push(...data.map(e=>({id:e.id,occurred_at:new Date(e.occurred_at)})));}
      imported.push(counter.name);
    }
    state.entries.forEach(v=>v.sort((a,b)=>a.occurred_at-b.occurred_at));
    renderList(); showToast(`Imported ${imported.length} counter${imported.length===1?'':'s'}`);
  } catch (e) { showToast(`Import error: ${e.message || 'invalid file format'}`); }
}

function bindEvents() {
  els.googleLogin.addEventListener('click', e => submitAuth(e, true));
  els.emailAuthForm.addEventListener('submit', submitAuth);
  els.signupButton.addEventListener('click', accountAction);
  els.resetPasswordButton.addEventListener('click', () => authModeView('forgot'));
  $('changePasswordButton').addEventListener('click', () => passwordView('change'));
  els.confirmDialog.addEventListener('cancel', () => { confirmResolver?.(false); confirmResolver = null; });
  els.fab.addEventListener('click', ()=>openCounterDialog());
  els.emptyAddButton.addEventListener('click', ()=>openCounterDialog());
  els.searchButton.addEventListener('click', ()=>{els.searchBar.classList.remove('hidden');els.searchInput.focus();});
  els.clearSearch.addEventListener('click', ()=>{state.search='';els.searchInput.value='';els.searchBar.classList.add('hidden');renderList();});
  els.searchInput.addEventListener('input',e=>{state.search=e.target.value;renderList();});
  els.menuButton.addEventListener('click',()=>els.userMenu.classList.toggle('hidden'));
  document.addEventListener('click',e=>{if(!e.target.closest('.top-actions')) els.userMenu.classList.add('hidden');});
  els.showMinusButton.addEventListener('click',()=>{state.showMinus=!state.showMinus;localStorage.setItem('bettercounter.showMinus',state.showMinus);updateMenu();renderList();});
  els.averageModeButton.addEventListener('click',()=>{state.averageMode=state.averageMode==='first_last'?'first_now':'first_last';localStorage.setItem('bettercounter.averageMode',state.averageMode);updateMenu();if(state.selectedId)renderDetails();});
  els.exportButton.addEventListener('click',exportCsv);
  els.importInput.addEventListener('change',e=>{const file=e.target.files?.[0]; if(file) importCsv(file); e.target.value='';});
  els.signOutButton.addEventListener('click',signOut);
  els.closeDetails.addEventListener('click',closeDetails);
  els.editCounterButton.addEventListener('click',()=>{const c=state.counters.find(x=>x.id===state.selectedId);if(c)openCounterDialog(c);});
  els.chartInterval.addEventListener('change',e=>{state.chartInterval=e.target.value;state.chartAnchor=new Date();renderDetails();});
  els.prevChart.addEventListener('click',()=>{state.chartAnchor=addInterval(startOfInterval(state.chartAnchor,state.chartInterval),state.chartInterval,-1);renderDetails();});
  els.nextChart.addEventListener('click',()=>{state.chartAnchor=addInterval(startOfInterval(state.chartAnchor,state.chartInterval),state.chartInterval,1);renderDetails();});
  els.chartTitleButton.addEventListener('click',()=>{state.chartAnchor=new Date();renderDetails();});
  els.resetCounterButton.addEventListener('click',async()=>{const c=state.counters.find(x=>x.id===state.selectedId);if(!c)return; if(await showConfirm('Reset counter?',`Delete all entries for “${c.name}” but keep the counter.`, 'Reset')) await deleteCounter(c,true);});
  els.deleteCounterButton.addEventListener('click',async()=>{const c=state.counters.find(x=>x.id===state.selectedId);if(!c)return; if(await showConfirm('Delete counter?',`Delete “${c.name}” and all its entries. This cannot be undone.`, 'Delete')) await deleteCounter(c,false);});
  els.counterForm.addEventListener('submit',e=>{e.preventDefault();const name=els.counterName.value.trim();const existingId=els.counterId.value; if(!name){els.counterFormError.textContent='Give the counter a name';els.counterFormError.classList.remove('hidden');return;} if(state.counters.some(c=>c.id!==existingId&&c.name.toLowerCase()===name.toLowerCase())){els.counterFormError.textContent='A counter with this name already exists';els.counterFormError.classList.remove('hidden');return;} const selected=els.colorPicker.querySelector('.selected')?.dataset.color||COLORS[0];saveCounter({id:existingId||null,name,interval:els.counterInterval.value,goal:Number(els.counterGoal.value||0),color:selected});});
  els.closeDialog.addEventListener('click',closeCounterDialog); els.cancelDialog.addEventListener('click',closeCounterDialog);
  els.deleteFromDialog.addEventListener('click',async()=>{const id=els.counterId.value;const c=state.counters.find(x=>x.id===id);if(c&&await showConfirm('Delete counter?',`Delete “${c.name}” and all its entries.`, 'Delete')) {closeCounterDialog(); await deleteCounter(c,false);}});
  els.confirmCancel.addEventListener('click',()=>{els.confirmDialog.close();confirmResolver?.(false);confirmResolver=null;});
  els.confirmOk.addEventListener('click',()=>{els.confirmDialog.close();confirmResolver?.(true);confirmResolver=null;});
}

function init() {
  bindEvents();
  setAuthBusy(true);
  if (!configured) {
    els.configHint.classList.remove('hidden');
    return;
  }
  try {
    if (!window.supabase?.createClient) throw new Error('Cannot load the Supabase library. Check your connection and reload.');
    if (cfg.SUPABASE_KEY.startsWith('sb_secret_')) throw new Error('Remove the secret key and use a publishable key.');
    supabase = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
    supabase.auth.onAuthStateChange(handleSession);
  } catch (e) {
    showAuthError(e.message || 'Could not start sign-in. Check config.js.');
  }
}

init();
