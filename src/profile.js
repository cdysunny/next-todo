async function thumbnail(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 8 * 1024 * 1024) throw new Error();
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 192;
    const { width, height } = image, side = Math.min(width, height);
    canvas.getContext('2d').drawImage(image, (width-side)/2, (height-side)/2, side, side, 0, 0, 192, 192);
    return canvas.toDataURL('image/jpeg', .85);
  } finally { image.close(); }
}

export function createProfile(courses) {
  const $ = id => document.getElementById(id);
  const panel = $('profile'), form = $('profile-form'), edit = $('profile-edit');
  const field = $('nickname'), file = $('portrait-file'), message = $('profile-message');
  let key, name, photo, ticket = 0;

  function display() {
    ticket++;
    form.reset();
    form.hidden = true;
    edit.hidden = false;
    message.textContent = '';
    $('profile-name').textContent = name;
    for (const icon of document.querySelectorAll('.portrait')) {
      icon.textContent = [...name][0]?.toUpperCase() || '';
      if (photo) {
        const img = new Image();
        img.alt = '';
        img.src = photo;
        icon.replaceChildren(img);
      }
    }
  }
  $('profile-open').onclick = () => {
    panel.showModal();
    panel.scrollTop = 0;
    courses.openSettings();
  };
  $('profile-back').onclick = () => panel.close();
  panel.onclose = display;
  edit.onclick = () => {
    edit.hidden = true;
    form.hidden = false;
    field.value = name;
    field.focus();
  };
  $('profile-cancel').onclick = display;
  form.onsubmit = async event => {
    event.preventDefault();
    const value = field.value.trim(), token = ++ticket;
    if (!value) { message.textContent = '请输入昵称。'; return; }
    let avatar = photo;
    try {
      if (file.files[0]) avatar = await thumbnail(file.files[0]);
    } catch {
      if (ticket === token) message.textContent = '请选择 8 MB 以内的 JPG、PNG 或 WebP 图片。';
      return;
    }
    if (ticket !== token || !panel.open) return;
    try { localStorage.setItem(key, JSON.stringify({ name: value, photo: avatar })); }
    catch { message.textContent = '本机无法保存资料，请检查存储权限。'; return; }
    name = value;
    photo = avatar;
    display();
  };
  return {
    reset(id, email = '') {
      if (panel.open) panel.close();
      $('profile-open').hidden = !id;
      $('profile-reminders').open = false;
      key = 'next-todo.profile.' + id;
      const [local, domain] = email.split('@');
      $('profile-email').textContent = !id ? '' : domain ? local.slice(0, 2) + '***@' + domain : '本地预览 · 未登录';
      name = !id ? '' : domain ? '我的账号' : '体验用户';
      photo = '';
      if (id) {
        try {
          const saved = JSON.parse(localStorage.getItem(key));
          if (typeof saved?.name === 'string' && saved.name) name = saved.name;
          if (saved?.photo?.startsWith('data:image/jpeg;base64,')) photo = saved.photo;
        } catch { /* Storage is optional for viewing the profile. */ }
      }
      display();
    }
  };
}
