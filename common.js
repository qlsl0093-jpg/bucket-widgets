// 모든 위젯이 같이 쓰는 도우미. data.json(노션에서 10분마다 갱신)을 읽어와요.
window.BL = (() => {
  const CAT = {
    '여행': '#7fa9d6', '건강·운동': '#6aa58f', '배움·자기계발': '#9b8cc9', '커리어': '#d9a63e', '관계': '#e08a8a',
    '돈·재테크': '#4f9a9a', '취미·경험': '#d4875f', '기록': '#8a9bb5', '기타': '#a0a7b2',
    '건강': '#6aa58f', '배움': '#9b8cc9', '돈': '#4f9a9a', '경험': '#d4875f',
  };
  const EXTRA = ['#c98fb8', '#7bb3a6', '#b99a6b', '#8fa3d1'];
  const catColor = c => CAT[c] || EXTRA[[...String(c)].reduce((a, ch) => a + ch.charCodeAt(0), 0) % EXTRA.length];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const P = s => { if (!s) return null; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  const days = (a, b) => Math.round((b - a) / 864e5);
  const dday = s => { const d = P(s); if (!d) return ''; const n = days(today, d); return n > 0 ? 'D-' + n : n === 0 ? 'D-DAY' : 'D+' + -n; };
  const md = s => { const d = P(s); return d ? (d.getMonth() + 1) + '.' + d.getDate() : ''; };
  const goal = it => it.target || it.end;
  const cls = st => st === '달성' ? 'done' : st === '진행중' ? 'ing' : '';
  /* 데이터: 마을 서버(Cloudflare, 1분마다 노션에서 갱신)에서 먼저 받고, 안 되면 저장소의 data.json을 써요.
     오두막은 주소 뒤 ?house=이름 (없으면 home) */
  const HOUSE = new URLSearchParams(location.search).get('house') || 'home';
  async function load() {
    try {
      const r = await fetch('https://bucket-village.shadowit-en.workers.dev/data?house=' + encodeURIComponent(HOUSE), { cache: 'no-store' });
      if (r.ok) return r.json();
    } catch (e) {}
    const r = await fetch('data.json?t=' + Math.floor(Date.now() / 6e4), { cache: 'no-store' });
    if (!r.ok) throw new Error('data.json ' + r.status);
    return r.json();
  }
  const ago = iso => {
    const m = Math.round((Date.now() - new Date(iso)) / 6e4);
    return m < 1 ? '방금 갱신' : m < 60 ? m + '분 전 갱신' : Math.round(m / 60) + '시간 전 갱신';
  };
  return { load, catColor, esc, today, P, days, dday, md, goal, cls, ago };
})();

/* 노션 페이지 링크를 누르면: 메인보드를 '사이드 보기가 열린 상태'로 다시 열어요 (?p=페이지&pm=s).
   노션이 위젯의 화면 이동을 막으면 새 탭으로 열어요. */
(() => {
  const BOARD = '441ef39b75e48091a750f3b989734cda';   // 메인보드(ʙᴜᴄᴋᴇᴛ ʟɪꜱᴛ) 페이지
  let origin = 'https://www.notion.so';
  try { const r = new URL(document.referrer); if (/notion\.(so|site|com)$/.test(r.hostname)) origin = r.origin; } catch (e) {}
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    const m = a.href.match(/([0-9a-f]{32})(?:[?#]|$)/i);
    if (!m || !/notion/.test(a.href)) return;
    e.preventDefault();
    const peek = origin + (origin.includes('app.notion.com') ? '/p/' : '/') + BOARD + '?p=' + m[1] + '&pm=s';
    const fallback = () => window.open(a.href, '_blank', 'noopener');
    /* 노션이 위젯의 화면 이동을 막으면 브라우저가 오류를 내요 → 그때만 새 탭 */
    try { window.top.location.href = peek; } catch (err) { fallback(); }
  });
})();
