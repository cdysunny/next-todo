import { cache } from './cache.js';
import { createClient } from '@supabase/supabase-js';
import { DAY } from './tasks.js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
export const demo = !url && !key && (import.meta.env.DEV || import.meta.env.MODE === 'demo');
const validUrl = value => { try { return ['https:', 'http:'].includes(new URL(value).protocol); } catch { return false; } };
export const configured = Boolean(validUrl(url) && key && (/^sb_publishable_/.test(key) || isLegacyAnon(key)));
function isLegacyAnon(value) {
  try { return JSON.parse(atob(value.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'))).role === 'anon'; }
  catch { return false; }
}
export const client = configured ? createClient(url, key) : null;

const columns = 'id,title,notes,is_important,due_at,completed_at,created_at';
function result({ data, error }) { if (error) throw error; return data; }
function existing(data) { if (!data) throw new Error('这条任务可能已在另一台设备删除，请刷新后再试。'); return data; }

export function cloudStore(userId) {
  return {
    async list() {
      const rows = [];
      const size = 100;
      let after;
      for (;;) {
        let query = client.from('tasks').select(columns).eq('user_id', userId).order('id').limit(size);
        if (after) query = query.gt('id', after);
        const page = result(await query);
        rows.push(...page);
        if (page.length < size) return rows;
        after = page.at(-1).id;
      }
    },
    async send(op) {
      const {account,operation,task,base,patch} = op;
      return result(await client.rpc('sync_task',{account,operation,task,base,patch}));
    }
  };
}

export function offlineStore(account, remote = cloudStore(account)) {
  const key = ['tasks',account];
  let active = true;
  const empty = () => ({rows:[],queue:[],last:0});
  const state = async () => (await cache(key)) ?? empty();
  const change = fn => cache(key,(data=empty())=>{
    if (!active) throw Error('会话已结束');
    fn(data);
    return data;
  });
  function enqueue(data,task,base,patch) {
    const draft = base ? {...base,...patch} :
      {...patch,id:task,created_at:new Date().toISOString(),completed_at:patch.completed_at ?? null};
    data.queue.push({account,operation:crypto.randomUUID(),task,base,patch,draft});
    data.rows = data.rows.filter(row=>row.id!==task);
    if (patch) data.rows.push(draft);
    return draft;
  }
  async function write(task,patch,create=false,expected) {
    let result;
    await change(data=>{
      const base = create ? null : expected ?? existing(data.rows.find(row=>row.id===task));
      result = enqueue(data,task,base,patch);
    });
    return result;
  }
  async function sync() {
    const blocked = new Set();
    while (active) {
      const {queue} = await state();
      for (const item of queue) if (item.conflict) blocked.add(item.task);
      const op = queue.find(item=>!blocked.has(item.task));
      if (!op) break;
      if (!active) return;
      const accepted = await remote.send(op);
      if (typeof accepted !== 'boolean') throw Error('同步响应异常');
      await change(data=>{
        const item = data.queue.find(o=>o.operation===op.operation);
        if (!item) return;
        if (accepted) data.queue.splice(data.queue.indexOf(item),1);
        else item.conflict = true;
      });
    }
    if (!active) return;
    const rows = await remote.list();
    return change(data=>{
      const pending = new Set(data.queue.map(o=>o.task));
      data.rows = [...rows.filter(r=>!pending.has(r.id)),...data.rows.filter(r=>pending.has(r.id))];
      for (const op of data.queue) if (op.conflict) op.cloud = rows.find(r=>r.id===op.task) ?? null;
      data.last = Date.now();
    });
  }
  return {
    state, list:async()=> (await state()).rows,
    add:patch=>write(crypto.randomUUID(),patch,true),
    edit:(id,patch,row)=>write(id,patch,false,row), remove:(id,row)=>write(id,null,false,row),
    sync:()=> navigator.locks ? navigator.locks.request('sync:'+account,sync) : sync(),
    stop:()=>{active=false;},
    clear:()=>cache(key,()=>undefined),
    resolve:(task,copy)=>change(data=>{
      const conflict = data.queue.find(o=>o.task===task && o.conflict);
      if (!conflict || conflict.cloud === undefined) throw Error('请先联网获取云端版本');
      const {draft} = data.queue.findLast(o=>o.task===task);
      data.queue = data.queue.filter(o=>o.task!==task);
      data.rows = data.rows.filter(r=>r.id!==task);
      if (conflict.cloud) data.rows.push(conflict.cloud);
      if (copy) {
        const {id,created_at,...fields} = draft;
        enqueue(data,crypto.randomUUID(),null,fields);
      }
    })
  };
}

export function memoryStore() {
  const now = Date.now();
  const sample = [
    ['提交方案初稿', '发出前，确认预算和交付日期。', true, now + 4 * 3600_000],
    ['寄出退货包裹', '取件码在订单详情里。', false, now - 2 * 3600_000],
    ['整理下周阅读笔记', '从上次标记的三篇文章开始。', true, now + 3 * DAY],
    ['清理下载文件夹', null, false, null],
    ['确认会议时间', null, false, null, true]
  ];
  const values = new Map();
  for (const [title, notes, is_important, due, done] of sample) {
    const id = crypto.randomUUID();
    values.set(id, { id, title, notes, is_important, due_at: due ? new Date(due).toISOString() : null, completed_at: done ? new Date(now).toISOString() : null, created_at: new Date(now).toISOString() });
  }
  return {
    async list() { return [...values.values()]; },
    async add(task) { const row = { ...task, id: crypto.randomUUID(), completed_at: null, created_at: new Date().toISOString() }; values.set(row.id, row); return row; },
    async edit(id, patch) { const row = { ...existing(values.get(id)), ...patch }; values.set(id, row); return row; },
    async remove(id) { const row = existing(values.get(id)); values.delete(id); return row; }
  };
}
