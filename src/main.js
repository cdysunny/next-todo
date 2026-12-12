import './style.css';
import './glacier.css';
import { todaySummary, currentWeek } from './schedule.js';
import { client, demo, offlineStore, memoryStore } from './store.js';
import { createScheduleUI } from './schedule-ui.js';
import { createProfile } from './profile.js';
import { registerPlugin } from '@capacitor/core';
import { androidApp, widgetData } from './android-reminders.js';
import { createTaskStack } from './task-stack.js';
import { GROUPS, summarize, groupOf, isOverdue, isUrgent, fields, localInput, endOfDay } from './tasks.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
function el(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }
function button(text, className, action) { const node = el('button', text, className); node.type = 'button'; node.addEventListener('click', action); return node; }
function message(node, text) { node.textContent = text; node.hidden = !text; }
function readable(error, fallback) { return error instanceof Error && /[\u4e00-\u9fff]/u.test(error.message) ? error.message : fallback; }
const auth = $('#auth'), dash = $('#dashboard'), quick = $('#quick'), editor = $('#editor'), editForm = $('#editor-form'), confirmDialog = $('#confirm');
const courseUI = createScheduleUI(client, () => { if (!$('#home-view').hidden) render(); else publishWidget(); });
const profile = createProfile(courseUI);
const fmt = new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const shortFmt = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const formatDue = value => `${shortFmt.format(new Date(value))} 截止`;
const preferredMotion = matchMedia('(prefers-reduced-motion: reduce)');
let store, userId, deck = [], view = 'pending', filter = null, editing = null, editTrigger, editBusy = false;
const stack = createTaskStack({
  saveNote: async (id, notes, original) => {
    let saved;
    await write(s => s.edit(id, { notes }, original), row => { saved = row; put(row); });
    return saved;
  },
  editTask: row => openEditor(row, taskTitle(row.id)),
  confirmDiscard: () => ask('放弃未保存的备注？', '关闭后，这次修改不会保留。', '放弃修改'),
  restoreFocus: id => (taskTitle(id) || $(`[data-view="${view}"]`))?.focus({ preventScroll: true }),
  formatDue: value => `截止：${fmt.format(new Date(value))}`
});
function taskTitle(id) { return $(`#${view}-list [data-focus="title-${CSS.escape(id)}"]`); }
let loadTicket = 0, writeVersion = 0, writeCount = 0, hasLoaded = false, firstLoad = true, pendingScroll = 0, bannerAction;
const rowBusy = new Set();
const site = new URL(location.pathname, location.origin);
const emailSite = androidApp ? new URL('https://cdysunny.github.io/next-todo/') : site;
const params = new URLSearchParams(location.search);
const requested = params.get('view');
const callbackHash = new URLSearchParams(location.hash.slice(1));
const recoveryLink = requested === 'reset' || callbackHash.get('type') === 'recovery';
const authLinkError = params.has('error') || callbackHash.has('error');
let recovery = false, authMode = ['register', 'forgot'].includes(requested) ? requested : 'login';
let awaitingRecovery = recoveryLink;
let noticeTimer;

function notice(text, label, action, duration = 2000) {
  clearTimeout(noticeTimer);
  bannerAction = action;
  $('#notice').hidden = !text;
  $('#notice-text').textContent = text;
  message($('#notice-action'), label ?? '');
  if (text) noticeTimer = setTimeout(closeNotice, duration);
}
function closeNotice() {
  const hadFocus = $('#notice').contains(document.activeElement);
  notice('');
  if (hadFocus) $('.tabs button[aria-pressed="true"]')?.focus();
}
$('#notice-action').onclick = () => bannerAction?.();
$('#notice-close').onclick = closeNotice;

const legendButtons = GROUPS.map((label, index) => {
  const item = button('', '', () => { if (view === 'done') changeView('pending'); filter = filter === index ? null : index; render(); });
  item.setAttribute('aria-pressed', 'false');
  const dot = el('span', null, 'dot'); dot.style.setProperty('--dot', `var(--group-${index})`);
  item.append(dot, el('span', label), el('span', null, 'legend-count'));
  $('#legend').append(item);
  return item;
});

function updateCount(selector, current) {
  const node = $(selector), previous = node.textContent;
  if (previous === String(current)) return;
  for (const animation of node.getAnimations()) animation.cancel();
  node.textContent = current;
  if (previous && hasLoaded && !$('#todo-view').hidden && !preferredMotion.matches) {
    node.animate([{ transform: `translateY(${current > Number(previous) ? '65%' : '-65%'})`, opacity: .2 },
      { transform: 'translateY(0)', opacity: 1 }], { duration: 180, easing: 'ease-out' });
  }
}
const cnDate = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'long',day:'numeric',weekday:'long'});
const cnTime = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
$('#home-all').onclick = () => { $('#todo-tab').click(); filter = null; changeView('pending'); };
$('#home-add').onclick = () => { $('#home-all').click(); quick.elements.title.focus(); };
$('#home-week').onclick = () => { $('#course-tab').click(); $('#course-week').click(); };
$('#profile').addEventListener('close', () => render());
function renderHome(now, pending) {
  const { classes, monday, loading, failed } = courseUI.snapshot();
  const { remaining, minutes, total, done } = todaySummary(classes, deck, now);
  const week = monday && currentWeek(monday);
  $('#home-date').textContent = cnDate.format(now) + (week > 0 && week <= 30 ? ' · 第 '+week+' 周' : '');
  const hour = parseInt(cnTime.format(now),10);
  const name = $('#profile-name').textContent;
  $('#home-title').textContent = (hour < 12 ? '早上好' : hour < 18 ? '下午好' : '晚上好') + (name && name !== '我的账号' ? '，'+name : '');
  const next = remaining[0], first = pending[0];
  const status = loading ? '正在读取课程…' : failed ? '未能读取课表，点击重试' : monday ? '今天没有剩余课程' : '点击头像导入课表';
  const detail = c => cnTime.format(new Date(c.starts_at)) + ' · ' + (c.place || '地点待定');
  $('#hero-caption').textContent = next ? '下一节课 · 还有 '+minutes+' 分钟' : first ? '建议先做' : '今日安排';
  $('#hero-title').textContent = next?.title || first?.title || (hasLoaded ? '暂无待办' : $('#load-message').textContent);
  $('#hero-detail').textContent = next ? detail(next) : first?.due_at ? formatDue(first.due_at) : status;
  $('#glacier').onclick = next ? () => courseUI.showDetail(next) : first ? () => stack.open(pending, first.id) : () => $('#home-all').click();
  $('#home-count').textContent = done+' / '+total;
  $('#home-progress').max = total || 1; $('#home-progress').value = done;
  $('#home-tasks').replaceChildren(...(pending.length ? pending.slice(0,2).map(t=>makeRow(t,now,false,pending)) :
    [button(hasLoaded ? '添加一件事' : $('#load-message').textContent, 'link', () => $(hasLoaded?'#home-add':'#home-all').click())]));
  $('#home-classes').replaceChildren(...(next ? remaining.map(c=>button(detail(c)+'　'+c.title,'home-course',()=>courseUI.showDetail(c))) :
    [button(status,'link',()=>$(monday || failed ? '#course-tab':'#profile-open').click())]));
}

const widget = androidApp && !demo ? registerPlugin('DeskWidget') : null;
const toggle = $('#widget-enabled');
let lastWidget, widgetTarget;
function publishWidget() {
  if (!widget) return;
  const enabled = userId && toggle.checked;
  const snapshot = courseUI.snapshot();
  if (enabled && (!hasLoaded || snapshot.loading)) return;
  const json = enabled ? JSON.stringify(widgetData(snapshot.classes,deck)) : '';
  if (lastWidget === json) return;
  lastWidget = json;
  widget.update({json}).catch(()=>{lastWidget=undefined; notice('桌面小组件更新失败，请重试。');});
}
function openWidget(target) {
  if (!store) { widgetTarget=target; return; }
  if ($('#profile').open) $('#profile').close();
  $(target==='tasks'?'#todo-tab':'#course-tab').click();
}
if (widget) {
  $('#widget-settings').hidden=false;
  widget.addListener('navigate',({target})=>openWidget(target));
  toggle.onchange=()=>{
    localStorage.setItem('widgets:'+userId,String(toggle.checked));
    publishWidget();
  };
}

function render() {
  if (!store) return;
  publishWidget();
  const now = Date.now(), { pending, done, counts } = summarize(deck, now);
  if (!$('#home-view').hidden) renderHome(now, pending);
  const visiblePending = filter === null ? pending : pending.filter(row => groupOf(row, now) === filter);
  updateCount('#pending-count', pending.length);
  updateCount('#done-count', done.length);
  $('#total').textContent = pending.length;
  let start = 0;
  const stops = counts.flatMap((count, index) => {
    const old = start;
    start += count;
    return count ? [`var(--group-${index}) ${100 * old / pending.length}% ${100 * start / pending.length}%`] : [];
  });
  $('#ring').style.setProperty('--slices', stops.join(',') || 'var(--border) 0% 100%');
  legendButtons.forEach((item, index) => {
    item.setAttribute('aria-pressed', String(view === 'pending' && filter === index));
    item.lastElementChild.textContent = `${counts[index]} 件 · ${pending.length ? Math.round(100 * counts[index] / pending.length) : 0}%`;
    item.disabled = !hasLoaded;
  });
  $('#filter-bar').hidden = view !== 'pending' || filter === null;
  $('#filter-label').textContent = filter === null ? '' : `正在查看：${GROUPS[filter]}`;
  for (const tab of $$('[data-view]')) tab.setAttribute('aria-pressed', String(tab.dataset.view === view));
  const pendingList = $('#pending-list'), doneList = $('#done-list');
  pendingList.hidden = view !== 'pending'; doneList.hidden = view !== 'done';
  const list = view === 'pending' ? pendingList : doneList;
  const focusKey = list.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
  if (hasLoaded) {
    const items = view === 'pending' ? visiblePending : done;
    const renderKey = JSON.stringify([view, filter, [...rowBusy], items.map(t => [t, isUrgent(t, now), isOverdue(t, now)]), pending[0]?.id]);
    if (list.dataset.renderKey !== renderKey) {
      list.dataset.renderKey = renderKey;
      if (items.length) list.replaceChildren(...items.map(t => makeRow(t, now, t.id === pending[0]?.id, items)));
      else list.replaceChildren(el('p', view === 'done' ? '还没有已完成的任务。' : filter === null ? '暂时没有待办，记下你想做的第一件事吧。' : '这个分组暂时没有任务。', 'empty'));
      if (focusKey) (list.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`) || $(`[data-view="${view}"]`)).focus({ preventScroll: true });
    }
  } else {
    delete list.dataset.renderKey;
    list.replaceChildren();
  }
}

function makeRow(row, now, next, items) {
  const article = el('article', null, 'task');
  if (next) article.dataset.next = '';
  const line = el('div', null, 'task-line');
  const check = button('', 'task-check', () => setCompleted(row, !row.completed_at));
  check.dataset.focus = `check-${row.id}`;
  check.setAttribute('aria-label', `${row.completed_at ? '重新打开' : '完成'}：${row.title}`);
  check.setAttribute('aria-pressed', String(Boolean(row.completed_at)));
  check.setAttribute('aria-disabled', String(rowBusy.has(row.id)));
  const glyph = el('span', '✓'); glyph.setAttribute('aria-hidden', 'true'); check.append(glyph);
  const title = button('', 'task-title', () => stack.open(items, row.id));
  title.dataset.focus = `title-${row.id}`;
  title.setAttribute('aria-haspopup', 'dialog');
  title.setAttribute('aria-controls', 'task-stack');
  const tags = el('span', null, 'task-meta');
  if (next) tags.append(el('span', '建议先做', 'label next'));
  if (row.is_important) tags.append(el('span', '重要', 'label'));
  if (!row.completed_at && isOverdue(row, now)) tags.append(el('span', '已逾期', 'label overdue'));
  else if (!row.completed_at && isUrgent(row, now)) tags.append(el('span', '紧急', 'label urgent'));
  if (row.due_at) tags.append(el('span', formatDue(row.due_at)));
  else if (row.completed_at) tags.append(el('span', `${shortFmt.format(new Date(row.completed_at))} 完成`));
  else if (!tags.childElementCount) tags.append(el('span', '无截止时间'));
  const arrow = el('span', '›', 'chevron'); arrow.setAttribute('aria-hidden', 'true');
  title.append(el('strong', row.title), tags, arrow);
  line.append(check, title);
  if (row.completed_at) {
    line.classList.add('task-line-completed');
    const remove = button('删除', 'link task-delete', () => void removeCompleted(row));
    remove.dataset.focus = `delete-${row.id}`;
    remove.setAttribute('aria-label', `删除：${row.title}`);
    remove.setAttribute('aria-disabled', String(rowBusy.has(row.id)));
    line.append(remove);
  }
  article.append(line);
  return article;
}
function changeView(next) {
  if (view === next) return;
  if (view === 'pending') pendingScroll = window.scrollY;
  view = next;
  render();
  if (next === 'pending') window.scrollTo({ top: pendingScroll, behavior: 'instant' });
}
for (const control of $$('[data-view]')) control.onclick = () => changeView(control.dataset.view);
$('#clear-filter').onclick = () => { filter = null; render(); $('[data-view="pending"]').focus({ preventScroll: true }); };

const panel = $('#sync-panel');
function showSync(source,data,reason='') {
  if (source !== store) return;
  panel.hidden = false;
  const time = data.last ? '上次同步 '+shortFmt.format(data.last) : '尚未同步';
  panel.replaceChildren(el('span',[reason,time,data.queue.length+' 项待同步'].filter(Boolean).join(' · ')),
    button('同步','link',()=>void refresh(source)));
  for (const op of data.queue.filter(o=>o.conflict && o.cloud !== undefined)) {
    const last = data.queue.findLast(o=>o.task===op.task);
    const box = el('div','本地'+(last.patch?'':'已删除')+'「'+last.draft.title+'」 · 云端'+(op.cloud?'「'+op.cloud.title+'」':'已删除'));
    for (const copy of [false,true]) box.append(button(copy?'另存为新任务':'使用云端','link',async()=>{
      try { await source.resolve(op.task,copy); if(store===source) void load(); }
      catch { if(store===source) notice('未能处理冲突，请重试。'); }
    }));
    panel.append(box);
  }
}
async function refresh(source) {
  if (!source?.sync || source !== store) return;
  if (source.busy) { source.again=true; return; }
  source.busy=true;
  const version = writeVersion;
  try {
    const state = await source.state();
    if (source!==store) return;
    showSync(source,state,navigator.onLine?'同步中':'离线');
    if (!navigator.onLine || source!==store) return;
    const {data:{session}} = await client.auth.getSession();
    if (source !== store) return;
    if (!session || session.user.id!==userId || session.expires_at*1000<=Date.now()) {
      showSync(source,state,'请重新登录后同步');
      panel.append(button('重新登录','link',()=>{clearDashboard(); showAuth('login');}));
      return;
    }
    const data = await source.sync();
    if (source!==store) return;
    showSync(source,data);
    if (!writeCount && version===writeVersion) { deck=data.rows; render(); }
  } catch(error) {
    const data = await source.state().catch(()=>null);
    if (data) showSync(source,data,error.code==='PGRST202'?'服务器尚未升级':error.code==='42501'?'请重新登录':'同步失败，已保留本机数据');
  } finally {
    source.busy=false;
    if(source.again) {source.again=false; void refresh(source);}
  }
}
for (const event of ['online','offline']) window.addEventListener(event,()=>void refresh(store));

async function load(initial = false) {
  if (!store || (writeCount && !initial)) return;
  const source = store, ticket = ++loadTicket, version = writeVersion;
  if (!hasLoaded) { $('#load-state').hidden = false; $('#load-message').textContent = '正在载入待办…'; $('#retry-load').hidden = true; }
  try {
    const rows = await source.list();
    if (source !== store || ticket !== loadTicket || version !== writeVersion) return;
    deck = rows; hasLoaded = true; void refresh(source); $('#load-state').hidden = true; render();
  } catch {
    if (source !== store || ticket !== loadTicket || version !== writeVersion) return;
    $('#load-state').hidden = false;
    $('#load-message').textContent = hasLoaded ? '没有同步到最新待办。当前显示上次载入的内容。' : '暂时无法载入待办，请检查网络后重试。';
    $('#retry-load').hidden = false;
    render();
  }
}
$('#retry-load').onclick = () => void load();

async function write(operation, update) {
  const source = store;
  if (!source) return false;
  const needsLoad = !hasLoaded;
  writeCount++;
  writeVersion++;
  try {
    const row = await operation(source);
    if (source !== store) return false;
    update(row);
    return true;
  } catch (error) {
    if (source !== store) return false;
    throw error;
  } finally {
    if (source === store) {
      writeCount--;
      if (needsLoad && !writeCount) void load();
      else if (!writeCount) void refresh(source);
    }
  }
}
function put(row) { deck = [...deck.filter(t => t.id !== row.id), row]; render(); }
function removeFromDeck(id) {
  deck = deck.filter(task => task.id !== id);
  render();
}
async function removeCompleted(row) {
  if (!store || rowBusy.has(row.id) || confirmDialog.open) return;
  const source = store;
  if (!await ask('删除这件已完成任务？', `「${row.title}」删除后不可恢复。`, '删除') || store !== source
    || rowBusy.has(row.id) || !deck.find(task => task.id === row.id)?.completed_at) return;
  rowBusy.add(row.id); render();
  try {
    if (await write(s => s.remove(row.id,row), () => removeFromDeck(row.id))) notice(`已删除：${row.title}`);
  } catch (error) { notice(readable(error, '未能删除任务，请重试。')); }
  finally { if (store === source) { rowBusy.delete(row.id); render(); } }
}
async function settleCompletedRow(id) {
  const control = $(`#pending-list [data-focus="check-${CSS.escape(id)}"]`);
  if (!control || view !== 'pending' || $('#todo-view').hidden || preferredMotion.matches) return;
  const article = control.closest('article');
  const height = article.getBoundingClientRect().height;
  control.dataset.settled = '';
  article.style.overflow = 'hidden';
  const animation = article.animate([
    { height: `${height}px`, opacity: 1, offset: 0 },
    { height: `${height}px`, opacity: 1, offset: .27 },
    { height: '0px', opacity: 0, borderBlockWidth: '0px', marginBlockEnd: '-7px' }
  ], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' });
  await animation.finished.catch(() => {});
}
async function setCompleted(row, completed) {
  if (rowBusy.has(row.id)) return;
  const source = store;
  message($('#task-action-error'), '');
  rowBusy.add(row.id); render();
  try {
    if (!await write(async s => {
      const saved = await s.edit(row.id, { completed_at: completed ? new Date().toISOString() : null }, row);
      if (completed && source === store) await settleCompletedRow(row.id);
      return saved;
    }, put)) return;
    notice(`${completed ? '已完成' : '已重新打开'}：${row.title}`, completed ? '撤销' : null, completed ? () => void setCompleted(row, false) : null, completed ? 5000 : 2000);
  } catch (error) { message($('#task-action-error'), readable(error, `「${row.title}」更新失败，请检查网络后重试。`)); }
  finally { if (store === source) { rowBusy.delete(row.id); render(); } }
}

const dueToggle = $('#quick-due-toggle');
function openQuickDue(open) { $('#quick-due').hidden = !open; dueToggle.setAttribute('aria-expanded', String(open)); }
function showQuickDue() { dueToggle.textContent = quick.elements.due.value ? formatDue(new Date(quick.elements.due.value)) : '截止时间'; }
dueToggle.onclick = () => openQuickDue($('#quick-due').hidden);
for (const preset of $$('[data-day]')) preset.onclick = () => { quick.elements.due.value = preset.dataset.day === 'clear' ? '' : endOfDay(Number(preset.dataset.day)); showQuickDue(); };
quick.elements.due.addEventListener('input', showQuickDue);
let quickBusy = false;
quick.onsubmit = async event => {
  event.preventDefault();
  if (quickBusy || !store) return;
  const source = store;
  message($('#quick-error'), '');
  let values;
  try { values = fields(quick.elements); } catch (error) { message($('#quick-error'), error.message); return; }
  const submit = quick.querySelector('[type="submit"]');
  const snapshot = JSON.stringify(values);
  quickBusy = true; submit.disabled = true; submit.textContent = '添加中…';
  try {
    let added;
    if (!await write(s => s.add(values), row => { added = row; put(row); })) return;
    try { if (JSON.stringify(fields(quick.elements)) === snapshot) { quick.reset(); openQuickDue(false); showQuickDue(); } } catch { /* Preserve any new input typed during the save. */ }
    const visible = view === 'pending' && (filter === null || groupOf(added, Date.now()) === filter);
    notice(`已添加：${added.title}`, visible ? null : '查看新任务', visible ? null : () => {
      changeView('pending'); filter = null; render();
      const node = $(`[data-focus="title-${CSS.escape(added.id)}"]`);
      node?.focus({ preventScroll: true }); node?.scrollIntoView({ block: 'nearest' });
    });
  } catch (error) { message($('#quick-error'), readable(error, '未能添加任务，已保留输入，请重试。')); }
  finally { if (source === store) { quickBusy = false; submit.disabled = false; submit.textContent = '＋ 添加'; } }
};

function openEditor(row, trigger) {
  editing = row; editTrigger = trigger;
  editForm.elements.title.value = row.title;
  editForm.elements.important.checked = row.is_important;
  editForm.elements.due.value = localInput(row.due_at);
  editForm.elements.notes.value = row.notes || '';
  message($('#editor-error'), '');
  editor.showModal();
}
function ask(title, body, action) {
  $('#confirm-title').textContent = title; $('#confirm-message').textContent = body; $('#confirm-action').textContent = action;
  confirmDialog.returnValue = '';
  return new Promise(resolve => { confirmDialog.addEventListener('close', () => resolve(confirmDialog.returnValue === 'confirm'), { once: true }); confirmDialog.showModal(); });
}
function dirty() {
  if (!editing) return false;
  const form = editForm.elements;
  return form.title.value !== editing.title || form.notes.value !== (editing.notes || '') || form.important.checked !== editing.is_important || form.due.value !== localInput(editing.due_at);
}
async function closeEditor() {
  if (!editor.open || editor.dataset.closing) return;
  editor.dataset.closing = 'true';
  if (!preferredMotion.matches) await Promise.allSettled(editor.getAnimations().map(a => a.finished));
  editor.close(); delete editor.dataset.closing;
  if (editTrigger?.isConnected) editTrigger.focus({ preventScroll: true });
  else if (editing) ($(`[data-focus="title-${CSS.escape(editing.id)}"]`) || $(`[data-view="${view}"]`))?.focus({ preventScroll: true });
  editing = null;
}
async function requestEditorClose() {
  if (editBusy || confirmDialog.open || editor.dataset.closing) return;
  if (dirty() && !await ask('放弃未保存的修改？', '关闭后，这次修改不会保留。', '放弃修改')) return;
  await closeEditor();
}
for (const b of $$('[data-close-editor]')) b.onclick = () => void requestEditorClose();
editor.addEventListener('cancel', event => { event.preventDefault(); void requestEditorClose(); });
function editorBusy(value, saving = false) {
  editBusy = value;
  for (const control of editForm.querySelectorAll('button,input,textarea')) control.disabled = value;
  editForm.querySelector('[type="submit"]').textContent = saving ? '保存中…' : '保存';
}
editForm.onsubmit = async event => {
  event.preventDefault(); if (!editing || editBusy || editor.dataset.closing) return;
  const source = store, id = editing.id; let values;
  try { values = fields(editForm.elements); } catch (error) { message($('#editor-error'), error.message); return; }
  const patch = Object.fromEntries(Object.entries(values).filter(([key, value]) => {
    if (key === 'due_at') return localInput(value) !== localInput(editing.due_at);
    return value !== (key === 'notes' ? editing.notes || null : editing[key]);
  }));
  if (!Object.keys(patch).length) { await closeEditor(); return; }
  editorBusy(true, true); message($('#editor-error'), '');
  try { if (await write(s => s.edit(id, patch, editing), put)) { await closeEditor(); if (source === store) notice(`已保存：${values.title}`); } }
  catch (error) { message($('#editor-error'), readable(error, '未能保存修改，已保留输入，请重试。')); }
  finally { if (source === store) editorBusy(false); }
};
$('#delete-task').onclick = async () => {
  if (!editing || editBusy || confirmDialog.open) return;
  const source = store, row = editing;
  if (!await ask('删除这件待办？', `「${row.title}」删除后不可恢复。`, '删除') || source !== store) return;
  editorBusy(true); message($('#editor-error'), '');
  try {
    if (await write(s => s.remove(row.id,row), () => removeFromDeck(row.id))) {
      await closeEditor(); if (source === store) notice(`已删除：${row.title}`);
    }
  } catch (error) { message($('#editor-error'), readable(error, '未能删除任务，请重试。')); }
  finally { if (source === store) editorBusy(false); }
};

function clearDashboard() {
  store?.stop?.();
  panel.hidden=true; panel.replaceChildren();
  $('#home-tasks').replaceChildren(); $('#home-classes').replaceChildren();
  $('#glacier').onclick = null;
  for (const node of $$('#home-view h1, #glacier > span, #hero-title, #home-date, #home-count')) node.textContent = '';
  profile.reset();
  toggle.checked=false;
  publishWidget();
  courseUI.reset();
  stack.reset();
  store = null; userId = null; deck = []; view = 'pending'; filter = null; editing = null; editTrigger = null;
  hasLoaded = false; writeCount = 0; rowBusy.clear(); pendingScroll = 0; loadTicket++;
  if (confirmDialog.open) confirmDialog.close(); if (editor.open) editor.close();
  delete editor.dataset.closing; editForm.reset(); editorBusy(false); message($('#editor-error'), '');
  quick.reset(); quickBusy = false; quick.querySelector('[type="submit"]').disabled = false; quick.querySelector('[type="submit"]').textContent = '＋ 添加';
  openQuickDue(false); showQuickDue(); message($('#quick-error'), ''); message($('#task-action-error'), ''); notice('');
  for (const selector of ['#pending-count', '#done-count']) $(selector).textContent = '';
  for (const list of [$('#pending-list'), $('#done-list')]) { list.replaceChildren(); delete list.dataset.renderKey; }
}
function showDashboard(id, email) {
  if (store && userId === id) return;
  clearDashboard(); userId = id; store = demo ? memoryStore() : offlineStore(id);
  auth.hidden = true; auth.replaceChildren(); dash.hidden = false; $('#demo-note').hidden = !demo;
  toggle.checked=!!widget && localStorage.getItem('widgets:'+id)==='true';
  courseUI.reset(demo ? undefined : id);
  profile.reset(id, email);
  $('#home-tab').click(); courseUI.showFromNotification();
  if (demo && params.has('profile')) $('#profile-open').click();
  render(); void load(true);
  if (widgetTarget) {openWidget(widgetTarget); widgetTarget=null;}
}

function authURL(mode, base = site) { const target = new URL(base); if (mode !== 'login') target.searchParams.set('view', mode); return target; }
function authLink(label, mode) {
  const node = el('a', label); node.href = authURL(mode);
  node.addEventListener('click', event => { if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); awaitingRecovery = false; history.pushState({}, '', authURL(mode)); authMode = mode; showAuth(mode); });
  return node;
}
function showAuth(mode, initialNotice = '') {
  dash.hidden = true; $('#profile-open').hidden = true; auth.hidden = false;
  const names = { login: '登录', register: '注册', forgot: '找回密码', reset: '设置新密码', expired: '链接无效或已过期', unconfigured: '站点尚未配置', loading: '正在检查登录状态…' };
  const box = el('div', null, 'auth-card'), title = el('h1', names[mode]); title.id = 'auth-title'; box.append(title); auth.replaceChildren(box);
  if (mode === 'loading') return;
  if (mode === 'unconfigured') { box.append(el('p', '当前站点还没有可用的 Supabase 配置，请联系站点管理员。')); return; }
  if (mode === 'expired') { box.append(el('p', '请重新申请密码重置邮件后，打开最新一封邮件中的链接。'), authLink('重新申请', 'forgot'), authLink('返回登录', 'login')); return; }
  const result = el('p', initialNotice, 'auth-message'); result.setAttribute('role', 'status'); result.hidden = !initialNotice;
  const failure = el('p', null, 'error'); failure.setAttribute('role', 'alert'); failure.hidden = true;
  const form = el('form', null, 'auth-form');
  const addInput = (label, type, name, autocomplete) => {
    const caption = el('label', label), input = el('input'); input.type = type; input.name = name; input.autocomplete = autocomplete; input.required = true;
    if (type !== 'password') { caption.append(input); form.append(caption); return; }

    if (mode !== 'login') input.minLength = 8;
    input.id = `auth-${name}`; caption.htmlFor = input.id;
    const field = el('div', null, 'auth-password-field'), control = el('div', null, 'auth-password-control');
    const toggle = button(null, 'auth-password-toggle', () => {
      const visible = input.type === 'password';
      input.type = visible ? 'text' : 'password';
      toggle.setAttribute('aria-label', `${visible ? '隐藏' : '显示'}${name === 'repeat' ? '确认密码' : '密码'}`);
    });
    toggle.setAttribute('aria-label', name === 'repeat' ? '显示确认密码' : '显示密码');
    toggle.setAttribute('aria-controls', input.id);
    toggle.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/><path class="auth-password-slash" d="m4 4 16 16"/></svg>';
    control.append(input, toggle); field.append(caption, control); form.append(field);
  };
  if (mode !== 'reset') addInput('邮箱', 'email', 'email', 'email');
  if (mode !== 'forgot') addInput(mode === 'reset' ? '新密码（至少 8 个字符）' : mode === 'register' ? '密码（至少 8 个字符）' : '密码', 'password', 'password', mode === 'login' ? 'current-password' : 'new-password');
  if (mode === 'reset') addInput('再次输入新密码', 'password', 'repeat', 'new-password');
  const submit = el('button', { login: '登录', register: '注册', forgot: '发送重置邮件', reset: '保存新密码' }[mode], 'primary'); submit.type = 'submit';
  const isRegistration = mode === 'register';
  let invalidField, shake;
  function clearRegistrationError() {
    invalidField?.removeAttribute('aria-invalid');
    invalidField?.removeAttribute('aria-describedby');
    invalidField = undefined;
    shake?.cancel();
    shake = undefined;
  }
  function showRegistrationError(input, text) {
    invalidField = input;
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', failure.id);
    message(failure, text);
    input.focus();
    if (!preferredMotion.matches) shake = input.animate([0, -4, 4, -3, 2, 0].map(x => ({
      transform: `translateX(${x}px)`
    })), { duration: 300, easing: 'ease-out' });
  }
  if (isRegistration) {
    submit.replaceChildren(el('span', '注册', 'register-button-label'));
    failure.id = 'register-error';
    form.noValidate = true;
    form.addEventListener('input', event => {
      if (event.target === invalidField) { clearRegistrationError(); message(failure, ''); }
    });
  }
  form.append(failure, submit); box.append(result, form);
  const links = el('nav', null, 'auth-links'); links.setAttribute('aria-label', '账号操作');
  if (mode === 'login') links.append(authLink('创建账号', 'register'), authLink('忘记密码？', 'forgot'));
  else if (mode !== 'reset') links.append(authLink('返回登录', 'login'));
  if (links.childElementCount) box.append(links);
  form.onsubmit = async event => {
    event.preventDefault(); if (submit.disabled) return;
    message(failure, ''); message(result, '');
    const email = form.elements.email?.value.trim(), password = form.elements.password?.value;
    if (isRegistration) {
      clearRegistrationError();
      if (!email || form.elements.email.validity.typeMismatch) {
        showRegistrationError(form.elements.email, email ? '请输入有效的邮箱地址。' : '请输入邮箱地址。'); return;
      }
      if (password.length < form.elements.password.minLength) {
        showRegistrationError(form.elements.password, '密码至少需要 8 个字符。'); return;
      }
    }
    if (mode === 'reset' && password !== form.elements.repeat.value) { message(failure, '两次输入的密码不一致。'); return; }
    submit.disabled = true; form.setAttribute('aria-busy', 'true');
    try {
      if (mode === 'login') {
        const { error } = await client.auth.signInWithPassword({ email, password }); if (error) throw error;
      } else if (mode === 'register') {
        const { data, error } = await client.auth.signUp({ email, password, options: { emailRedirectTo: String(emailSite) } }); if (error) throw error;
        if (!data.session) { form.reset(); message(result, '请查收邮箱验证邮件，验证之后即可登录。'); }
      } else if (mode === 'forgot') {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: String(authURL('reset', emailSite)) }); if (error) throw error;
        message(result, '如果该邮箱已注册，你将收到重置邮件。');
      } else if (mode === 'reset' && recovery) {
        const { error } = await client.auth.updateUser({ password }); if (error) throw error;
        const { error: signoutError } = await client.auth.signOut({ scope: 'local' }); if (signoutError) throw signoutError;
        recovery = false; authMode = 'login'; history.replaceState({}, '', site); showAuth('login', '密码已更新，请用新密码登录。');
      }
    } catch (error) {
      const messages = { login: '登录失败，请检查邮箱、密码和网络。', register: '暂时无法注册，请检查输入或稍后再试。', forgot: '暂时无法发送重置邮件，请稍后再试。', reset: '暂时无法设置新密码，请重试或重新申请链接。' };
      message(failure, error?.code === 'email_not_confirmed' ? '请先在邮件中验证邮箱地址。' : messages[mode]);
    } finally { submit.disabled = false; form.removeAttribute('aria-busy'); }
  };
}

$('#sign-out').onclick = async () => {
  const account = userId;
  const source = store;
  const pending = !demo && (await source.state().catch(()=>null))?.queue.length;
  if (source !== store) return;
  if (!await ask('确认退出登录？', pending ? '还有 '+pending+' 项未同步，退出将放弃这些更改。' : demo ? '本地预览不会退出真实账号。' : '下次使用需要重新登录。', '退出登录') || account !== userId) return;
  if (demo) { $('#profile').close(); notice('本地预览中，没有登录真实账号。'); return; }
  const control = $('#sign-out'); control.disabled = true;
  try { await courseUI.beforeSignOut(); if (source!==store) return; const { error } = await client.auth.signOut({ scope: 'local' }); if (error) throw error; await source.clear(); }
  catch { if ($('#profile').open) $('#profile-message').textContent = '退出登录失败，请重试。'; else notice('退出登录失败，请重试。'); }
  finally { control.disabled = false; }
};
const ownerKey = 'offline-owner:'+import.meta.env.VITE_SUPABASE_URL;
function restoreOffline() {
  if (navigator.onLine || recoveryLink || awaitingRecovery || recovery) return false;
  const owner = localStorage.getItem(ownerKey);
  if (!owner) return false;
  showDashboard(owner);
  return true;
}
function authEvent(event, session) {
  if (session && !recoveryLink) localStorage.setItem(ownerKey,session.user.id);
  if (!session && event==='INITIAL_SESSION' && restoreOffline()) return;
  if (event === 'PASSWORD_RECOVERY' && session && awaitingRecovery) { recovery = true; clearDashboard(); showAuth('reset'); return; }
  if (event === 'SIGNED_OUT') {
    localStorage.removeItem(ownerKey);
    if (userId) localStorage.removeItem('widgets:'+userId);
    const expired = Boolean(store) && !$('#sign-out').disabled;
    recovery = false; awaitingRecovery = false; clearDashboard(); authMode = 'login'; history.replaceState({}, '', site);
    showAuth('login', expired ? '会话已结束，请重新登录。' : ''); return;
  }
  if (recovery || awaitingRecovery) return;
  if (session) { if (document.visibilityState === 'visible' && userId === session.user.id && !firstLoad) return; history.replaceState({}, '', site); showDashboard(session.user.id, session.user.email); }
  else { clearDashboard(); showAuth(authMode, authLinkError ? '验证链接无法使用，请重新申请或返回登录。' : ''); }
  firstLoad = false;
}
window.addEventListener('popstate', () => { if (!store && !recovery && client) { const mode = new URLSearchParams(location.search).get('view'); awaitingRecovery = mode === 'reset'; authMode = ['register', 'forgot'].includes(mode) ? mode : 'login'; showAuth(awaitingRecovery ? 'expired' : authMode); } });
window.addEventListener('hashchange', () => {
  const next = new URLSearchParams(location.hash.slice(1));
  if (client && next.get('type') === 'recovery' && next.has('access_token')) location.reload();
});
const narrow = matchMedia('(max-width: 720px)');
function overviewLayout() { $('#overview').open = !narrow.matches; }
overviewLayout(); narrow.addEventListener('change', overviewLayout);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && store) { render(); void load(); } });
window.addEventListener('pageshow', event => { if (event.persisted && store) void load(); });
setInterval(() => { if (document.visibilityState === 'visible') render(); }, 30_000);

if (androidApp && !demo) {
  import('./android-updates.js').then(module => module.setupAndroidUpdates());
}
if (demo) {
  const preview = import.meta.env.DEV ? await import('./update-preview.js') : null;
  showDashboard('demo');
  preview?.setupUpdates(params);
}
else if (!client) showAuth('unconfigured');
else {
  if (!restoreOffline()) showAuth('loading');
  client.auth.onAuthStateChange((event, session) => { queueMicrotask(() => authEvent(event, session)); });
  const { data } = await client.auth.getSession().catch(() => ({ data: null }));
  if (recoveryLink) {
    await new Promise(resolve => setTimeout(resolve, 0));
    if (!recovery && !store) showAuth('expired');
  } else if (!store && !recovery && firstLoad) authEvent('INITIAL_SESSION', data?.session);
}
