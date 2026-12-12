export function createTaskStack({ saveNote, editTask, confirmDiscard, restoreFocus, formatDue }) {
  const byId = id => document.getElementById(id);
  const dialog = byId('task-stack'), face = dialog.querySelector('.stack-face'), back = dialog.querySelector('.stack-back');
  const form = byId('stack-note-form'), notes = form.elements.notes, save = form.querySelector('[type=submit]');
  const close = byId('stack-close'), prev = byId('stack-prev'), next = byId('stack-next');
  const editNote = byId('stack-edit-notes'), cancelNote = byId('stack-note-cancel'), error = byId('stack-error');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let rows = [], index = 0, origin, drag, moving = false, saving = false, confirming = false, revision = 0;
  const active = () => rows[index];
  const adjacent = offset => rows[index + offset];
  const clearDrag = () => {
    const pointer = drag?.pointer;
    drag = undefined;
    if (pointer != null && face.hasPointerCapture(pointer)) face.releasePointerCapture(pointer);
    face.style.transform = '';
  };
  function controls() {
    prev.disabled = !adjacent(-1) || !form.hidden;
    next.disabled = !adjacent(1) || !form.hidden;
    close.disabled = saving;
  }
  function showNoteEditor(open) {
    form.hidden = !open;
    byId('stack-actions').hidden = open;
    error.hidden = true;
    controls();
    if (open) { notes.value = active()?.notes ?? ''; notes.focus(); }
  }
  function render() {
    const row = active();
    if (!row) return;
    byId('stack-position').textContent = `第 ${index + 1} 张，共 ${rows.length} 张`;
    byId('stack-title').textContent = row.title;
    byId('stack-due').textContent = row.due_at ? formatDue(row.due_at) : '未设置截止时间';
    byId('stack-notes').textContent = row.notes || '暂无备注';
    editNote.textContent = row.notes ? '修改备注' : '添加备注';
    back.hidden = rows.length < 2;
    showNoteEditor(false);
  }
  function shut(focus = true) {
    revision++;
    clearDrag();
    for (const animation of dialog.getAnimations({ subtree: true })) animation.cancel();
    moving = saving = confirming = false;
    notes.disabled = save.disabled = cancelNote.disabled = false;
    save.textContent = '保存备注';
    if (dialog.open) dialog.close();
    rows = [];
    notes.value = '';
    byId('stack-title').textContent = byId('stack-notes').textContent = '';
    if (focus && origin) restoreFocus(origin);
    origin = undefined;
  }
  async function requestClose() {
    if (saving || confirming) return;
    if (!form.hidden && notes.value !== (active()?.notes ?? '')) {
      const ticket = revision;
      confirming = true;
      try { if (!await confirmDiscard() || ticket !== revision) return; }
      finally { if (ticket === revision) confirming = false; }
    }
    shut();
  }
  async function step(offset, from = 'none') {
    if (moving || !dialog.open || !form.hidden || !adjacent(offset)) return;
    const ticket = revision;
    const focusedNavigation = [prev, next].includes(document.activeElement);
    moving = true;
    if (!reduced.matches) {
      const distance = (dialog.clientWidth + face.offsetWidth) / 2 + 48;
      const fly = face.animate([{ transform: from, opacity: 1 },
        { transform: `translateX(${-offset * distance}px) rotate(${-offset * 17}deg)`, opacity: 0 }],
      { duration: 220, easing: 'cubic-bezier(.25,.7,.25,1)', fill: 'forwards' });
      const rise = back.animate([{ transform: 'translateY(14px) scale(.95)' }, { transform: 'translateY(0) scale(1)' }],
        { duration: 220, easing: 'ease-out', fill: 'forwards' });
      await Promise.allSettled([fly.finished, rise.finished]);
      if (ticket !== revision) return;
      fly.cancel(); rise.cancel();
    }
    index += offset;
    moving = false;
    render();
    if (focusedNavigation && (document.activeElement === document.body || document.activeElement.disabled))
      (offset > 0 ? prev : next).focus({ preventScroll: true });
  }
  function release(event, canceled = false) {
    if (drag?.pointer !== event.pointerId) return;
    const { x, dx, sampleX, sampleAt, horizontal } = drag;
    const from = face.style.transform || 'none';
    clearDrag();
    if (!horizontal) return;
    const distance = canceled ? dx : event.clientX - x;
    const velocity = (event.clientX - sampleX) / Math.max(16, event.timeStamp - sampleAt);
    const offset = distance < 0 ? 1 : -1;
    const flick = Math.abs(distance) >= 36 && Math.sign(velocity) === Math.sign(distance) && Math.abs(velocity) > .65;
    if (!canceled && adjacent(offset) && (Math.abs(distance) >= face.offsetWidth * .28 || flick)) {
      void step(offset, from);
    } else if (!reduced.matches) {
      face.animate([{ transform: from }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }
  face.addEventListener('pointerdown', event => {
    if (moving || drag || rows.length < 2 || !form.hidden || !event.isPrimary || event.button !== 0 ||
      event.target.closest('button, input, textarea, label, a')) return;
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, dx: 0,
      sampleX: event.clientX, sampleAt: event.timeStamp, horizontal: false };
    face.setPointerCapture(event.pointerId);
  });
  face.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    const x = event.clientX - drag.x, y = event.clientY - drag.y;
    if (!drag.horizontal) {
      if (Math.abs(y) > 8 && Math.abs(y) > Math.abs(x)) { clearDrag(); return; }
      if (Math.abs(x) < 8) return;
      drag.horizontal = true;
    }
    drag.dx = x;
    if (event.timeStamp - drag.sampleAt > 90) {
      drag.sampleX = event.clientX;
      drag.sampleAt = event.timeStamp;
    }
    if (!reduced.matches) {
      const displacement = adjacent(x < 0 ? 1 : -1) ? x : x * .25;
      face.style.transform = `translateX(${displacement}px) rotate(${Math.max(-12, Math.min(12, displacement / 13))}deg)`;
    }
  });
  face.addEventListener('pointerup', event => release(event));
  face.addEventListener('pointercancel', event => release(event, true));
  face.addEventListener('lostpointercapture', event => release(event, true));
  close.onclick = () => void requestClose();
  dialog.addEventListener('cancel', event => { event.preventDefault(); void requestClose(); });
  prev.onclick = () => void step(-1);
  next.onclick = () => void step(1);
  dialog.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || !form.hidden ||
      !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    void step(event.key === 'ArrowLeft' ? -1 : 1);
  });
  editNote.onclick = () => { if (!moving) showNoteEditor(true); };
  cancelNote.onclick = () => { if (!saving) { showNoteEditor(false); editNote.focus(); } };
  byId('stack-edit-task').onclick = () => {
    if (moving) return;
    const row = active();
    shut(false);
    editTask(row);
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (saving || form.hidden || !active()) return;
    const ticket = revision, value = notes.value.trim() || null;
    if (value === (active().notes || null)) { showNoteEditor(false); editNote.focus(); return; }
    saving = notes.disabled = save.disabled = cancelNote.disabled = true;
    save.textContent = '保存中…';
    error.hidden = true;
    controls();
    try {
      const updated = await saveNote(active().id, value, active());
      if (ticket !== revision || !updated) return;
      rows[index] = updated;
      render();
      editNote.focus();
    } catch {
      if (ticket !== revision) return;
      error.textContent = '未能保存备注，已保留输入，请重试。';
      error.hidden = false;
    } finally {
      if (ticket === revision) {
        saving = notes.disabled = save.disabled = cancelNote.disabled = false;
        save.textContent = '保存备注';
        controls();
        if (!error.hidden) notes.focus();
      }
    }
  };
  return {
    open(items, id) {
      if (dialog.open || !items.some(item => item.id === id)) return;
      rows = items.slice(); origin = id; index = rows.findIndex(item => item.id === id);
      render(); dialog.showModal();
    },
    reset: () => shut(false),
  };
}
