import { registerPlugin } from '@capacitor/core';
import { checkFeed } from './releases.js';
import './releases.css';

const mb = bytes => (bytes / 1048576).toFixed(2) + ' MB';
export async function setupAndroidUpdates(native = registerPlugin('AppUpdates')) {
  const avatar = document.getElementById('profile-open');
  const entry = document.createElement('button');
  entry.className = 'check-release';
  entry.setAttribute('aria-label', '检查更新');
  entry.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5"/></svg>检查更新<small></small>›';
  document.getElementById('sign-out').before(entry);
  const sheet = document.createElement('dialog');
  sheet.className = 'release-sheet';
  sheet.setAttribute('aria-labelledby', 'release-title');
  sheet.innerHTML = `
    <div class="release-symbol" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="M12 24 24 12l12 12M24 12v24"/></svg></div>
    <h2 id="release-title" tabindex="-1" autofocus></h2>
    <p class="release-meta"></p>
    <div class="release-notes"><p class="release-body"></p>
      <details><summary>版本记录</summary><p class="release-history"></p></details>
    </div>
    <p class="release-hint" role="status"></p>
    <button class="release-action primary"></button>
    <button class="release-later link"></button>
    <button class="release-stop link">取消下载</button>`;
  document.body.append(sheet);
  const find = s => sheet.querySelector(s);
  const badge = entry.querySelector('small'), action = find('.release-action');
  const later = find('.release-later'), stop = find('.release-stop'), hint = find('.release-hint');
  let state = 'checking', current = '', feed = { history: [] }, timer, epoch = 0, pendingInstall = false, checkedDay;
  const key = 'android.release.daily.v1';
  const day = () => new Date().toLocaleDateString();
  const show = () => { if (!sheet.open) sheet.showModal(); };
  const messages = {
    checking: ['正在检查更新', '检查中', '检查中'],
    empty: ['暂无已发布版本', '暂无发布', '完成'],
    latest: ['已是最新版本', '已是最新', '完成'],
    error: ['检查失败', '重试', '重新检查'],
    available: ['发现新版本', '有更新', '立即更新'],
    downloading: ['正在下载', '下载中', '正在连接…'],
    failed: ['下载未完成', '重试', '重新下载'],
    ready: ['下载完成', '待安装', '立即安装'],
    installing: ['正在校验安装包', '校验中', '正在校验…']
  };

  function render(next, message = '') {
    state = next;
    const { update, history, required } = feed;
    const [title, label, primary] = messages[next];
    const downloading = next === 'downloading';
    avatar.classList.toggle('release-dot', !!update);
    badge.textContent = next === 'available' ? '新版 ' + update.tag : label;
    find('h2').textContent = required && next === 'available' ? '需要更新才能继续' : title;
    find('.release-meta').textContent = update ? 'v' + current + ' → ' + update.tag + ' · ' + mb(update.size)
      : current ? '当前版本 v' + current : '';
    find('.release-notes').hidden = !history.length;
    find('.release-body').textContent = update?.notes || '';
    find('.release-history').textContent = history.map(r => r.tag + '  ' + r.notes).join('\n\n');
    hint.textContent = message || (required ? '此版本为必要更新，请安装后继续使用。' : '');
    action.disabled = ['checking', 'installing', 'downloading'].includes(next);
    action.classList.toggle('progress', downloading);
    action.textContent = primary;
    action.style.setProperty('--amount', '0%');
    for (const attr of ['role','aria-label','aria-valuenow']) action.removeAttribute(attr);
    if (downloading) {
      action.setAttribute('role', 'progressbar');
      action.setAttribute('aria-label', '下载进度');
    }
    later.hidden = required || ['latest','empty','installing'].includes(next);
    later.textContent = downloading ? '后台下载' : '稍后再说';
    stop.hidden = !downloading;
  }

  async function install() {
    if (document.hidden) { pendingInstall = true; return; }
    pendingInstall = false;
    show();
    render('installing');
    try {
      const { permission } = await native.install();
      render('ready', permission ? '请允许此应用安装软件，返回后点「立即安装」。' : '请在系统安装窗口中确认更新。');
    } catch (error) {
      render(error.code === 'INVALID_APK' ? 'failed' : 'ready', error.message);
    }
  }

  async function poll(token, mirror, restoring = false) {
    if (token !== epoch) return;
    try {
      const result = await native.status();
      if (token !== epoch) return;
      if (result.state === 'idle' || result.version !== feed.update.version) throw new Error();
      if (result.state === 'ready') {
        render('ready');
        if (restoring) show();
        else if (document.hidden) pendingInstall = true;
        else if (sheet.open || !document.querySelector('dialog[open]:not(#profile)')) await install();
        else show();
        return;
      }
      const percent = Math.max(0, Math.min(99, Math.floor(100 * result.bytes / result.size)));
      action.setAttribute('aria-valuenow', percent);
      action.style.setProperty('--amount', percent + '%');
      action.textContent = percent + '% · ' + mb(Math.max(0, result.bytes)) + ' / ' + mb(result.size);
      badge.textContent = '下载中 ' + percent + '%';
      hint.textContent = result.state === 'paused' ? '下载已暂停，等待系统恢复。' : mirror ? '正在尝试备用渠道…' : '';
      timer = setTimeout(() => poll(token, mirror), 600);
    } catch {
      if (token !== epoch) return;
      if (!mirror) return start(true);
      await native.cancel().catch(() => {});
      if (token !== epoch) return;
      render('failed', '下载失败，请检查网络和存储空间后重试。');
      show();
    }
  }

  async function start(mirror = false) {
    const token = ++epoch;
    find('details').open = false;
    render('downloading');
    try {
      await native.download({ ...feed.update, mirror });
      if (token !== epoch) return;
      try { localStorage.setItem(key + '.job', JSON.stringify({ feed, mirror })); } catch {}
      poll(token, mirror);
    } catch (err) {
      if (token === epoch) render('failed', err.message);
    }
  }

  async function check(manual) {
    checkedDay = day();
    render('checking');
    if (manual) show();
    try {
      const info = await native.info();
      current = info.version;
      document.querySelector('#profile footer').textContent = '待办与课表 · v' + current;
      if (!manual) {
        let job, cached;
        try {
          job = JSON.parse(localStorage.getItem(key + '.job'));
          cached = JSON.parse(localStorage.getItem(key));
        } catch {}
        if (info.active && job?.feed?.update) {
          feed = job.feed;
          render('downloading');
          if (feed.required) show();
          poll(++epoch, job.mirror, true);
          return;
        }
        if (cached?.day === day() && cached.current === current && !cached.feed.required) {
          feed = cached.feed;
          render(feed.update ? 'available' : feed.history.length ? 'latest' : 'empty');
          return;
        }
      }
      feed = await checkFeed(current);
      try { localStorage.setItem(key, JSON.stringify({ day: day(), feed, current })); } catch {}
      render(feed.update ? 'available' : feed.history.length ? 'latest' : 'empty');
      if (feed.update) show();
    } catch (error) { render('error', error.message); }
  }

  entry.onclick = () => ['checking','downloading','ready','installing'].includes(state) ? show() : check(true);
  action.onclick = () => {
    if (state === 'ready') install();
    else if (state === 'error') check(true);
    else if (state === 'available' || state === 'failed') start();
    else sheet.close();
  };
  later.onclick = () => sheet.close();
  sheet.oncancel = e => { if (feed.required || state === 'installing') e.preventDefault(); };
  stop.onclick = async () => {
    epoch++;
    clearTimeout(timer);
    stop.disabled = true;
    try { await native.cancel(); render('available'); }
    catch (error) { render('failed', error.message); }
    finally { stop.disabled = false; }
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && pendingInstall) install();
    else if (!document.hidden && !sheet.open && checkedDay !== day() &&
      !['checking','downloading','ready','installing'].includes(state)) check(false);
  });
  await check(false);
}
