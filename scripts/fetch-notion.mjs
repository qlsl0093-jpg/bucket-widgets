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

// 노션을 못 읽어도 배포는 멈추지 않게: 경고만 남기고 저장소에 있는 data.json을 그대로 써요
let bucketRows, taskRows, msgRows;
try {
  [bucketRows, taskRows, msgRows] = await Promise.all([queryAll(DB.bucket), queryAll(DB.tasks), queryAll(DB.message)]);
} catch (e) {
  console.log(`::warning::노션을 읽지 못해서 예전 data.json을 그대로 써요. 노션 메인보드 ⋯ → 연결에 연동이 추가됐는지 확인해 주세요.\n${e.message}`);
  process.exit(0);
}

// 세부 할 일을 버킷리스트별로 모으기 (관계가 25개를 넘으면 페이지 쪽에서는 잘려서, 할 일 쪽에서 세요)
const byBucket = {};
const deadlines = [];
const nameOf = {};
for (const r of bucketRows) nameOf[plainId(r.id)] = text(r.properties['버킷리스트']);
for (const t of taskRows) {
  const p = t.properties;
  /* 완료 체크 칸: 이름을 바꾸거나 지워도 찾도록 체크박스 칸을 직접 찾아요 */
  const done = !!(p['완료'] ?? Object.values(p).find(v => v?.type === 'checkbox'))?.checkbox;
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

const msg = msgRows.find(r => text(r.properties['이름']) === '말풍선 박스') || msgRows[0];
const message = msg ? { a: text(msg.properties['첫 줄']), b: text(msg.properties['둘째 줄']) } : null;

const data = { updated: new Date().toISOString(), items, deadlines, message };
await writeFile(new URL('../data.json', import.meta.url), JSON.stringify(data, null, 1) + '\n');
console.log(`data.json 저장: 버킷리스트 ${items.length}개, 마감 ${deadlines.length}개`);

// ---- 대표 사진 자동 채우기 ----
// 달성한 버킷리스트 중 사진 칸('결과물' 또는 '대표 사진')이 비어 있으면, 본문 '🎁 결과물' 아래 첫 사진을 찾아 대표 사진 칸에 넣어요.
// (완주 기록 갤러리 카드 사진용. 노션 연결에 '콘텐츠 업데이트' 권한이 있어야 해요. 실패해도 위젯 배포는 계속돼요)
const api = (path, opt = {}) => fetch(`https://api.notion.com/v1/${path}`, {
  ...opt, headers: { Authorization: `Bearer ${TOKEN}`, 'Notion-Version': '2022-06-28', ...(opt.body && !(opt.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(opt.headers || {}) },
});
async function childrenOf(id) {
  const out = []; let cursor;
  do {
    const res = await api(`blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`);
    if (!res.ok) throw new Error(`본문 읽기 실패 ${res.status}: ${await res.text()}`);
    const j = await res.json(); out.push(...j.results); cursor = j.has_more ? j.next_cursor : null;
  } while (cursor);
  return out;
}
const blockText = b => (b[b.type]?.rich_text || []).map(t => t.plain_text).join('');
function resultImage(blocks) {
  let inResult = false;
  for (const b of blocks) {
    if (/^heading_[123]$/.test(b.type)) {
      if (inResult) break;
      const t = blockText(b).trim();
      inResult = t.includes('🎁') || t === '결과물';  /* '🎯 원하는 결과물'은 빼고, '🎁 결과물' 칸만 */
      continue;
    }
    if (inResult && b.type === 'image') return b.image;
  }
  return null;
}
async function toFileValue(img, title) {
  if (img.type === 'external') return { type: 'external', name: title.slice(0, 90) || '대표 사진', external: { url: img.external.url } };
  // 노션에 올린 사진은 주소가 1시간 뒤 만료돼서, 내려받아 다시 올려요
  const file = await fetch(img.file.url); if (!file.ok) throw new Error(`사진 내려받기 실패 ${file.status}`);
  const type = file.headers.get('content-type') || 'image/png';
  const name = (new URL(img.file.url).pathname.split('/').pop() || 'photo.png').slice(0, 90);
  /* 파일 올리기는 새 API 버전에서만 허용되는 경우가 있어서, 막히면 새 버전으로 한 번 더 시도해요 */
  let ver = '2022-06-28';
  let up = await api('file_uploads', { method: 'POST', body: JSON.stringify({ filename: name, content_type: type }) });
  if (up.status === 403 || up.status === 400) { ver = '2025-09-03'; up = await api('file_uploads', { method: 'POST', headers: { 'Notion-Version': ver }, body: JSON.stringify({ filename: name, content_type: type }) }); }
  if (!up.ok) throw new Error(`올리기 준비 실패 ${up.status}: ${await up.text()}`);
  const { id } = await up.json();
  const form = new FormData(); form.append('file', new Blob([await file.arrayBuffer()], { type }), name);
  const sent = await api(`file_uploads/${id}/send`, { method: 'POST', headers: { 'Notion-Version': ver }, body: form });
  if (!sent.ok) throw new Error(`사진 올리기 실패 ${sent.status}: ${await sent.text()}`);
  return { type: 'file_upload', name, file_upload: { id } };
}
/* 사진 칸 이름: '결과물'이나 '대표 사진' 중 파일 칸으로 된 것 (노션에서 이름을 바꿔도 찾게) */
const photoProp = r => ['결과물', '대표 사진'].find(k => r.properties[k]?.type === 'files');
let filled = 0;
for (const r of bucketRows) {
  const p = r.properties, prop = photoProp(r);
  if (!prop || formula(p['진행상황']) !== '달성' || (p[prop].files || []).length) continue;
  try {
    const img = resultImage(await childrenOf(r.id));
    if (!img) continue;
    const value = await toFileValue(img, text(p['버킷리스트']));
    const res = await api(`pages/${r.id}`, { method: 'PATCH', body: JSON.stringify({ properties: { [prop]: { files: [value] } } }) });
    if (!res.ok) throw new Error(`대표 사진 넣기 실패 ${res.status}: ${await res.text()}`);
    filled++;
  } catch (e) {
    console.log(`::warning::대표 사진 자동 채우기 실패 (${text(p['버킷리스트'])}): ${e.message}`);
  }
}
if (filled) console.log(`대표 사진 ${filled}개 채움`);
