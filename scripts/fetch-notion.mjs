// 노션에서 버킷리스트 데이터를 읽어 data.json을 만드는 스크립트.
// GitHub Actions가 10분마다 실행해요. 직접 실행: NOTION_TOKEN=... node scripts/fetch-notion.mjs
import { writeFile } from 'node:fs/promises';

const TOKEN = process.env.NOTION_TOKEN;
if (!TOKEN) {
  console.log('NOTION_TOKEN이 없어서 건너뛰어요. 저장소에 있는 data.json을 그대로 써요.');
  process.exit(0);
}

const DB = {
  bucket: '441ef39b75e480d08752ee51d72225d1',  // ʙᴜᴄᴋᴇᴛʟɪꜱᴛ
  tasks: '442ef39b75e481d2878ad843b2a990f3',   // 세부 할 일
  message: '442ef39b75e481f89e26e2299684ce52', // 메인보드 문구
};

async function queryAll(id) {
  const rows = [];
  let cursor;
  do {
    const res = await fetch(`https://api.notion.com/v1/databases/${id}/query`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' },
      body: JSON.stringify(cursor ? { start_cursor: cursor, page_size: 100 } : { page_size: 100 }),
    });
    if (!res.ok) throw new Error(`노션 API 오류 ${res.status} (${id}): ${await res.text()}`);
    const j = await res.json();
    rows.push(...j.results);
    cursor = j.has_more ? j.next_cursor : null;
  } while (cursor);
  return rows;
}

const text = p => (p?.title || p?.rich_text || []).map(t => t.plain_text).join('').trim();
const date = p => p?.date || null;
const formula = p => p?.formula ? (p.formula.string ?? p.formula.number ?? p.formula.boolean ?? null) : null;
const plainId = id => id.replace(/-/g, '');

const [bucketRows, taskRows, msgRows] = await Promise.all([queryAll(DB.bucket), queryAll(DB.tasks), queryAll(DB.message)]);

// 세부 할 일을 버킷리스트별로 모으기 (관계가 25개를 넘으면 페이지 쪽에서는 잘려서, 할 일 쪽에서 세요)
const byBucket = {};
const deadlines = [];
const nameOf = {};
for (const r of bucketRows) nameOf[plainId(r.id)] = text(r.properties['버킷리스트']);
for (const t of taskRows) {
  const p = t.properties;
  const done = !!p['완료']?.checkbox;
  const due = date(p['마감일'])?.start || null;
  for (const rel of p['버킷리스트']?.relation || []) {
    const k = plainId(rel.id);
    (byBucket[k] = byBucket[k] || { done: 0, total: 0 });
    byBucket[k].total++;
    if (done) byBucket[k].done++;
    if (!done && due) deadlines.push({ name: text(p['할 일']), due, bucket: nameOf[k] || '', url: t.url });
  }
}
deadlines.sort((a, b) => a.due.localeCompare(b.due));

const items = bucketRows.map(r => {
  const p = r.properties;
  const name = text(p['버킷리스트']);
  if (!name) return null;
  const tk = byBucket[plainId(r.id)] || { done: 0, total: 0 };
  const prog = typeof formula(p['진행률']) === 'number' ? formula(p['진행률']) : (tk.total ? tk.done / tk.total : 0);
  const status = formula(p['진행상황']) || (tk.total && tk.done === tk.total ? '달성' : tk.done ? '진행중' : '시작 전');
  const period = date(p['진행 기간']);
  return {
    n: p['번호']?.formula?.number ?? p['번호']?.unique_id?.number ?? null,
    name,
    cat: p['카테고리']?.select?.name || '기타',
    status,
    p: Math.round(prog * 1000) / 1000,
    tasks: tk,
    start: period?.start || null,
    end: period?.end || null,
    target: date(p['목표 달성일'])?.start || null,
    done: date(p['실제 달성일'])?.start || null,
    url: r.url,
  };
}).filter(Boolean).sort((a, b) => (a.n ?? 1e9) - (b.n ?? 1e9));

// 달성한 항목은 이름에 취소선, 달성이 풀리면 취소선 지우기 (노션 수식은 제목 서식을 못 바꿔서 여기서 처리)
let struck = 0;
for (const r of bucketRows) {
  const runs = r.properties['버킷리스트']?.title || [];
  if (!runs.length || runs.some(t => t.type !== 'text')) continue; // 멘션 등이 섞인 제목은 건드리지 않음
  const want = formula(r.properties['진행상황']) === '달성';
  if (runs.every(t => !!t.annotations?.strikethrough === want)) continue;
  const title = runs.map(t => ({
    type: 'text',
    text: { content: t.text.content, link: t.text.link },
    annotations: { ...t.annotations, strikethrough: want },
  }));
  const res = await fetch(`https://api.notion.com/v1/pages/${r.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' },
    body: JSON.stringify({ properties: { '버킷리스트': { title } } }),
  });
  if (res.ok) struck++;
  else console.log(`취소선 처리 실패 (${text(r.properties['버킷리스트'])}): ${res.status} ${await res.text()}`);
}
if (struck) console.log(`취소선 ${struck}개 갱신`);

const msg = msgRows.find(r => text(r.properties['이름']) === '말풍선 박스') || msgRows[0];
const message = msg ? { a: text(msg.properties['첫 줄']), b: text(msg.properties['둘째 줄']) } : null;

const data = { updated: new Date().toISOString(), items, deadlines, message };
await writeFile(new URL('../data.json', import.meta.url), JSON.stringify(data, null, 1) + '\n');
console.log(`data.json 저장: 버킷리스트 ${items.length}개, 마감 ${deadlines.length}개`);
