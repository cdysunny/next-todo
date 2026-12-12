import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as schedule from '../src/schedule.js';

test('首页按北京日期筛选，已开课不再倒计时，跨日不计入今天',()=>{
  const now = Date.parse('2026-12-10T16:01:00Z');
  const rows = ['2026-12-10T16:01Z','2026-12-10T16:33Z','2026-12-11T16:00Z'].map(starts_at=>({starts_at}));
  const summary = schedule.todaySummary?.(rows,[{due_at:rows[0].starts_at,completed_at:rows[0].starts_at},{due_at:rows[2].starts_at}],now);
  assert.deepEqual(summary,{remaining:[rows[1]],minutes:32,total:1,done:1});
  assert.deepEqual(schedule.todaySummary([],[],now),{remaining:[],minutes:0,total:0,done:0});
});
