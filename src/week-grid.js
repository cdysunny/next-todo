const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function termBlocks(rows, saved) {
  const times = new Map(), boundaries = new Set(), used = new Set();
  for (const row of rows) {
    const periods = row.periods.split('-').map(Number);
    times.set(periods[0], new Date(Date.parse(row.starts_at) + 28800000).toISOString().slice(11,16));
    boundaries.add(periods[0]);
    boundaries.add(periods.at(-1) + 1);
    for (const period of periods) used.add(period);
  }
  if (Array.isArray(saved) && saved.length && saved.length <= 30 &&
    saved.every((block,i) => {
      if (!Array.isArray(block) || block.length !== 4) return false;
      const [a,b,from,to] = block;
      return Number.isInteger(a) && Number.isInteger(b) && a > (i ? saved[i-1][1] : 0) &&
        a <= b && b <= 30 && clock.test(from) && (to === '' || (clock.test(to) && to > from));
    }) && [...times].every(([p,time]) => saved.some(([a,,from]) => a === p && from === time)) &&
    [...used].every(p => saved.some(([a,b]) => a <= p && p <= b))) return saved;

  // Older imports only stored class starts. Split spans at known course boundaries.
  const edges = [...boundaries].sort((a,b) => a-b);
  return edges.flatMap((p,i) => used.has(p) ? [[p,edges[i+1]-1,times.get(p) || '','']] : []);
}
const days = ['一', '二', '三', '四', '五', '六', '日'];
function node(tag, text, cls) {
  const n = document.createElement(tag); n.className = cls || ''; if (text) n.textContent = text; return n;
}
export function fillWeekSkeleton(root) {
  const blocks = [[2, 2, 2], [3, 2, 1], [5, 2, 1], [6, 3, 1], [7, 3, 2], [3, 4, 1], [4, 4, 1], [5, 5, 1], [2, 6, 1], [6, 6, 1]];
  for (let col = 1; col <= 8; col++) blocks.push([col, 1, 1]);
  for (let row = 2; row <= 6; row++) blocks.push([1, row, 1]);
  root.replaceChildren(...blocks.map(([col, row, span]) => {
    const tile = node('span', '', row === 1 || col === 1 ? 'week-placeholder-label' : 'week-placeholder-card');
    tile.style.gridColumn = col;
    tile.style.gridRow = `${row} / span ${span}`;
    return tile;
  }));
}
export function renderWeekGrid(root, rows, monday, week, showDetail, schoolBlocks) {
  root.replaceChildren();
  root.style.setProperty('--block-count', Math.max(1, schoolBlocks.length));
  const start = Date.parse(`${monday}T00:00:00+08:00`) + (week - 1) * 604800000;
  const today = new Date(Date.now() + 28800000).toISOString().slice(0, 10);
  const range = [0, 6].map(day => new Date(start + day * 86400000 + 28800000).toISOString().slice(5, 10).replace('-', '/')).join(' – ');
  for (let d = 1; d <= 7; d++) {
    const date = new Date(start + (d - 1) * 86400000 + 28800000).toISOString().slice(0, 10);
    const heading = node('div', `周${days[d - 1]}\n${date.slice(5).replace('-', '/')}`, 'week-day');
    heading.style.gridColumn = d + 1; heading.style.gridRow = 1;
    if (date === today) heading.dataset.today = '';
    root.append(heading);
  }
  schoolBlocks.forEach(([first, last, from, to], index) => {
    const name = first === last ? first + '节' : `${first}–${last}节`;
    const label = node('div', [name,from,to].filter(Boolean).join('\n'), 'week-time');
    label.title = [name,from,to].filter(Boolean).join(' ');
    label.style.gridColumn = 1; label.style.gridRow = index + 2; root.append(label);
    for (let d = 1; d <= 7; d++) {
      const cell = node('div', '', 'week-cell'); cell.style.gridColumn = d + 1; cell.style.gridRow = index + 2; root.append(cell);
    }
  });
  const occupied = new Set();
  for (const row of rows) {
    const periods = row.periods.split('-').map(Number);
    const first = schoolBlocks.findIndex(([a, b]) => periods[0] >= a && periods[0] <= b);
    const last = schoolBlocks.findIndex(([a, b]) => periods.at(-1) >= a && periods.at(-1) <= b);
    if (first < 0 || last < 0) continue;
    for (let i = first; i <= last; i++) occupied.add(i);
    const card = node('button', '', 'week-course'); card.type = 'button';
    card.style.gridColumn = Number(row.day) + 1; card.style.gridRow = `${first + 2} / ${last + 3}`;
    const hash = [...row.title].reduce((n, c) => (n + c.codePointAt(0)) % 5, 0);
    card.dataset.color = hash; card.append(node('strong', row.title), node('span', row.place || '地点待定'));
    card.setAttribute('aria-label', `${row.title}，${row.place || '地点待定'}，${row.periods}节`);
    card.onclick = () => showDetail(row);
    root.append(card);
  }
  const tracks = schoolBlocks.map((_,i)=>occupied.size && !occupied.has(i)
    ? 'minmax(32px, .42fr)' : 'minmax(0, 1fr)');
  root.style.setProperty('--week-tracks',tracks.join(' '));
  return range;
}
