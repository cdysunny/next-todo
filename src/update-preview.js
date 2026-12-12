import './releases.css';

// Development demo only. No remote requests, device APIs or APK files.
export function setupUpdates(params) {
  const profile = document.getElementById('profile');
  const avatar = document.getElementById('profile-open');
  const required = params.get('updates') === 'required';
  const entry = document.createElement('button');
  entry.className = 'check-release';
  entry.setAttribute('aria-label', '检查更新');
  entry.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5"/></svg>检查更新<small></small>›`;
  profile.querySelector('#sign-out').before(entry);
  const sheet = document.createElement('dialog');
  sheet.className = 'release-sheet';
  sheet.setAttribute('aria-labelledby', 'release-title');
  sheet.innerHTML = `
    <div class="release-symbol" aria-hidden="true">
      <svg viewBox="0 0 48 48"><path d="M12 24 24 12l12 12M24 12v24"/></svg>
    </div>
    <h2 id="release-title" tabindex="-1" autofocus></h2>
    <p class="release-meta"></p>
    <div class="release-notes">
      <strong>本次更新</strong>
      <ul><li>在个人主页查看新版本和更新记录</li><li>下载时可以继续查看待办和课表</li><li>下载完成后提示安装</li></ul>
      <details><summary>版本记录</summary>
        <p><b>v1.6</b> 应用内更新与下载进度</p>
        <p><b>v1.5</b> 个人主页、头像与昵称</p>
        <p><b>v1.4</b> 整周课表与加载动画</p>
      </details>
    </div>
    <p class="release-hint"></p>
    <button class="release-action primary"></button>
    <button class="release-later link"></button>
    <button class="release-stop link">取消下载</button>`;
  const installer = document.createElement('dialog');
  installer.className = 'release-installer';
  installer.setAttribute('aria-label', '模拟系统安装');
  installer.innerHTML = `<h2>更新「待办与课表」？</h2><p>模拟安卓安装 · v1.6</p>
    <p>本次演示不会安装软件或更改手机数据。</p>
    <form method="dialog"><button class="link">取消</button><button class="primary" value="install">模拟安装</button></form>`;
  document.body.append(sheet, installer);
  const find = selector => sheet.querySelector(selector);
  const action = find('.release-action'), later = find('.release-later'), stop = find('.release-stop');
  let state = 'available', timer;

  function render() {
    const done = state === 'installed', busy = state === 'downloading', ready = state === 'ready';
    const locked = required && !done;
    avatar.classList.toggle('release-dot', !done);
    entry.querySelector('small').textContent = done ? '已是最新' : ready ? '待安装' : busy ? '下载中' : '新版 v1.6';
    profile.querySelector('footer').textContent = done ? '待办与课表 · v1.6 模拟版' : '待办与课表 · v1.5 预览版';
    find('h2').textContent = done ? '已是最新版本' : ready ? '下载完成' : busy ? '正在下载' : locked ? '需要更新才能继续' : '发现新版本';
    find('.release-meta').textContent = done ? '当前版本 v1.6' : 'v1.5   →   v1.6   ·   3.50 MB';
    find('.release-hint').textContent = locked ? '强制更新演示 · 仅模拟，不会实际安装' : '本地演示 · 不会实际下载或安装';
    action.disabled = busy;
    action.classList.toggle('progress', busy);
    if (busy) {
      action.setAttribute('role', 'progressbar');
      action.setAttribute('aria-label', '下载进度');
    } else {
      for (const key of ['role', 'aria-label', 'aria-valuenow']) action.removeAttribute(key);
      action.textContent = done ? '完成' : ready ? '立即安装' : '立即更新';
    }
    later.hidden = locked || done;
    later.textContent = busy ? '后台下载' : '稍后再说';
    stop.hidden = !busy;
  }
  function show() {
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }
  function install() {
    installer.returnValue = '';
    installer.showModal();
  }
  installer.onclose = () => {
    if (installer.returnValue !== 'install') return;
    state = 'installed';
    render();
    sheet.close();
  };
  function download() {
    state = 'downloading';
    find('details').open = false;
    render();
    const start = Date.now();
    function tick() {
      const percent = Math.min(100, Math.floor((Date.now() - start) / 80));
      action.style.setProperty('--amount', percent + '%');
      action.setAttribute('aria-valuenow', percent);
      action.textContent = percent + '%  ·  ' + (3.5 * percent / 100).toFixed(2) + ' / 3.50 MB';
      entry.querySelector('small').textContent = '下载中 ' + percent + '%';
      if (percent < 100) return;
      clearInterval(timer);
      state = 'ready';
      render();
      show();
      install();
    }
    timer = setInterval(tick, 100);
    tick();
  }
  action.onclick = () => {
    if (state === 'available') download();
    else if (state === 'ready') install();
    else sheet.close();
  };
  stop.onclick = () => {
    clearInterval(timer);
    state = 'available';
    render();
  };
  sheet.oncancel = event => { if (required && state !== 'installed') event.preventDefault(); };
  later.onclick = () => sheet.close();
  entry.onclick = show;
  render();
  if (params.has('updates')) {
    const day = new Date().toLocaleDateString();
    const key = 'preview.release.1.6.date';
    try {
      if (required || params.has('replay') || localStorage.getItem(key) !== day) show();
      if (!required) localStorage.setItem(key, day);
    } catch { if (!sheet.open) show(); }
  }
}
