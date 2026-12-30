/**
 * 每週「配招變化」資訊圖的 HTML 樣板（後台產圖頁與 scripts/weekly-changes/render.mjs 共用）。
 * 純字串組裝、不依賴 Vue／瀏覽器 API；圖片由呼叫端轉成 data URL 傳入。
 */
export const WEEKLY_CHANGES_WIDTH = 1080
export const WEEKLY_CHANGES_LANGS = ['zh', 'ja']
const SITE = 'victorpoke-champions.com'

// 地區型態在卡片上用短的前綴寫法（アローラキュウコン／阿羅拉九尾），不用括號長名
const REGION_PREFIX = [
  ['-alola', 'アローラ', '阿羅拉'],
  ['-galar', 'ガラル', '伽勒爾'],
  ['-hisui', 'ヒスイ', '洗翠'],
  ['-paldea', 'パルデア', '帕底亞'],
]

export const WEEKLY_CHANGES_TEXT = {
  zh: {
    font: "'Noto Sans CJK TC','Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif",
    mode: { double: '雙打', single: '單打' },
    title: (m) => `${m}配招週報`,
    sub: (top) => `排位 TOP${top}・招式／道具採用率變化`,
    topItem: '道具第 1 名換人了',
    newTop: '新的第 1 名',
    moves: '招式',
    items: '道具',
    up: '上升',
    down: '下降',
    rank: (r) => `第${r}名`,
    out: '榜外',
    none: '本週沒有變化超過 ±{t} 的項目',
    more: (n) => `另有 ${n} 項`,
    note: (t) => `數字為採用率（%）的差距，只列出變動 ${t} 個百分點以上的項目。「榜外」表示該週未列入來源資料。`,
    src: '資料來源：',
    foot: (a, b) => `${a} 與 ${b} 比較`,
    unofficial: '非官方・玩家自製',
    sample: '範例資料',
  },
  ja: {
    font: "'Noto Sans CJK JP','Noto Sans JP','Hiragino Sans','Hiragino Kaku Gothic ProN','Yu Gothic',sans-serif",
    mode: { double: 'ダブル', single: 'シングル' },
    title: (m) => `${m} 採用率週報`,
    sub: (top) => `ランクバトル TOP${top}・技／持ち物の採用率の変化`,
    topItem: '採用率1位の持ち物が変わったポケモン',
    newTop: '新1位',
    moves: '技',
    items: '持ち物',
    up: 'アップ',
    down: 'ダウン',
    rank: (r) => `${r}位`,
    out: '圏外',
    none: '{t}ポイント以上の変動はありませんでした',
    more: (n) => `ほか ${n} 件`,
    note: (t) => `数字は採用率（%）の差。${t}ポイント以上動いたものだけを掲載。「圏外」はその週のデータに載っていないことを示します。`,
    src: 'データ：',
    foot: (a, b) => `${a} と ${b} を比較`,
    unofficial: '非公式・ファンメイド',
    sample: 'サンプルデータ',
  },
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const nm = (o, lang) => (lang === 'ja' ? o?.ja || o?.zh : o?.zh || o?.ja) || o?.en || ''

/**
 * 寶可夢名稱。名冊的日文名不帶型態（ninetales-alola 也是「キュウコン」），
 * 中文名有時帶括號型態（「九尾 (阿羅拉的樣子)」），這裡統一補成短的寫法。
 */
export function speciesName(s, lang) {
  const base = nm(s, lang)
  const api = String(s?.speciesId || '').toLowerCase()
  const region = REGION_PREFIX.find(([key]) => api.includes(`${key}`) && new RegExp(`${key}(-|$)`).test(api))
  if (region && (lang === 'ja' || lang === 'zh')) {
    const prefix = lang === 'ja' ? region[1] : region[2]
    const plain = base.replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim()
    return plain.startsWith(prefix) ? plain : `${prefix}${plain}`
  }
  if (lang === 'ja' && s?.mega && !base.startsWith('メガ')) {
    const letter = api.match(/-mega-([a-z])$/)?.[1]?.toUpperCase() || ''
    return `メガ${base}${letter}`
  }
  return base
}
const pct = (v, t) => (v == null ? t.out : `${v.toFixed(1)}%`)
const sign = (d) => (d > 0 ? `+${d.toFixed(1)}` : `−${Math.abs(d).toFixed(1)}`)

function fmtDate(iso, tz = 'Asia/Taipei') {
  const d = new Date(iso)
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, month: 'numeric', day: 'numeric' }).formatToParts(d)
  return `${p.find((x) => x.type === 'month').value}/${p.find((x) => x.type === 'day').value}`
}

// 名稱太長時縮小字級，避免被右側數字欄切掉（日文道具名常有 8 字以上）
function nameSize(label, withIcon) {
  const len = [...String(label)].length + (withIcon ? 1.5 : 0)
  if (len > 9.5) return 'xs'
  if (len > 8) return 'sm'
  return ''
}

async function changeRow(c, kind, lang, t, art) {
  const [simg, iimg] = await Promise.all([art.species(c.species), kind === 'item' ? art.item(c.item) : null])
  const label = nm(c[kind], lang)
  return `<div class="row ${c.delta > 0 ? 'up' : 'down'}">
    <div class="sp">${simg ? `<img src="${simg}">` : ''}</div>
    <div class="txt"><small>${esc(t.rank(c.species.rank))}・${esc(speciesName(c.species, lang))}</small>
      <b class="${nameSize(label, Boolean(iimg))}">${iimg ? `<img class="ii" src="${iimg}">` : ''}<span>${esc(label)}</span></b></div>
    <div class="num"><b>${sign(c.delta)}</b><small>${pct(c.before, t)} → ${pct(c.after, t)}</small></div>
  </div>`
}

async function column(list, total, kind, dir, lang, t, threshold, art) {
  const rows = await Promise.all(list.map((c) => changeRow(c, kind, lang, t, art)))
  const empty = rows.length ? '' : `<div class="empty">${esc(t.none.replace('{t}', threshold))}</div>`
  const more = total > list.length ? `<div class="more">${esc(t.more(total - list.length))}</div>` : ''
  return `<div class="col"><div class="colh ${dir}">${dir === 'up' ? '▲' : '▼'} ${esc(dir === 'up' ? t.up : t.down)}</div>${rows.join('')}${empty}${more}</div>`
}

async function section(title, block, kind, lang, t, threshold, art) {
  if (!block) return ''
  return `<h2>${esc(title)}</h2><div class="cols">
    ${await column(block.up, block.totalUp, kind, 'up', lang, t, threshold, art)}
    ${await column(block.down, block.totalDown, kind, 'down', lang, t, threshold, art)}</div>`
}

async function topItems(list, lang, t, art) {
  if (!list?.length) return ''
  const cards = await Promise.all(
    list.map(async (c) => {
      const [simg, a, b] = await Promise.all([art.species(c.species), art.item(c.before), art.item(c.after)])
      return `<div class="swap">
        <div class="sp big">${simg ? `<img src="${simg}">` : ''}</div>
        <div class="who"><small>${esc(t.rank(c.species.rank))}</small><b>${esc(speciesName(c.species, lang))}</b></div>
        <div class="it old">${a ? `<img src="${a}">` : ''}<div><b>${esc(nm(c.before, lang))}</b><small>${pct(c.beforeRate, t)}</small></div></div>
        <div class="arrow">→</div>
        <div class="it new">${b ? `<img src="${b}">` : ''}<div><b>${esc(nm(c.after, lang))}</b><small>${pct(c.afterRate, t)}・${esc(t.newTop)}</small></div></div>
      </div>`
    }),
  )
  return `<h2>${esc(t.topItem)}</h2>${cards.join('')}`
}

const CSS = (font) => `
*{box-sizing:border-box;margin:0;padding:0}
body{width:1080px;font-family:${font};background:#f7f4f6;color:#1f2230}
.wrap{position:relative;padding:56px 56px 36px;background:radial-gradient(circle at 100% 0%,#ffd9dc 0,transparent 38%),radial-gradient(circle at 0% 100%,#e4e6ff 0,transparent 40%)}
.top{display:flex;justify-content:space-between;align-items:center}
.brand{display:flex;align-items:center;gap:12px;font-weight:900;font-size:26px}
.ball{width:34px;height:34px;border-radius:50%;border:4px solid #1f2230;background:linear-gradient(#d9363e 0 45%,#1f2230 45% 55%,#fff 55%);position:relative}
.ball:after{content:'';position:absolute;left:50%;top:50%;width:11px;height:11px;margin:-5.5px;border-radius:50%;background:#fff;border:3px solid #1f2230}
.season{font-size:22px;font-weight:700;color:#5d6375;background:#fff;border-radius:999px;padding:6px 18px;box-shadow:0 2px 8px rgba(31,34,48,.08)}
h1{font-size:64px;font-weight:900;margin-top:26px;letter-spacing:1px;line-height:1.1}
.range{display:flex;align-items:baseline;gap:18px;margin-top:12px}
.range b{font-size:40px;font-weight:900;color:#d9363e}
.range span{font-size:24px;color:#5d6375;font-weight:500}
h2{font-size:30px;font-weight:900;margin:34px 0 14px;display:flex;align-items:center;gap:12px}
h2:before{content:'';width:10px;height:30px;border-radius:5px;background:#d9363e}
.swap{display:flex;align-items:center;gap:16px;background:#fff;border-radius:22px;padding:14px 22px;margin-bottom:12px;box-shadow:0 6px 18px rgba(31,34,48,.08);border:3px solid #ffd2d5}
.who{width:190px}.who small{display:block;font-size:20px;color:#5d6375;font-weight:700}.who b{font-size:30px;font-weight:900}
.it{display:flex;align-items:center;gap:8px;flex:1}.it img{width:48px;height:48px;image-rendering:pixelated}
.it b{display:block;font-size:26px;font-weight:900}.it small{font-size:20px;color:#5d6375;font-weight:700}
.it.old{opacity:.55}.it.new small{color:#d9363e}
.arrow{font-size:36px;font-weight:900;color:#d9363e}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:18px}
.colh{font-size:22px;font-weight:900;padding:8px 18px;border-radius:12px;margin-bottom:10px}
.colh.up{background:#ffe1e3;color:#c22a33}.colh.down{background:#e1e6ff;color:#3b49b8}
.row{display:flex;align-items:center;gap:12px;background:#fff;border-radius:18px;padding:10px 16px;margin-bottom:10px;box-shadow:0 4px 12px rgba(31,34,48,.06)}
.sp{width:64px;height:64px;flex:none;display:flex;align-items:center;justify-content:center}
.sp img{max-width:100%;max-height:100%;object-fit:contain}
.sp.big{width:96px;height:96px}
.txt{flex:1;min-width:0}
.txt small{display:block;font-size:18px;color:#5d6375;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.txt b{display:flex;align-items:center;gap:4px;font-size:24px;letter-spacing:-.5px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.txt b.sm{font-size:21px}.txt b.xs{font-size:18px}
.txt b span{overflow:hidden;text-overflow:ellipsis}
.ii{width:30px;height:30px;flex:none;image-rendering:pixelated}
.num{text-align:right;flex:none}
.num b{display:block;font-size:34px;font-weight:900;line-height:1.1}
.num small{font-size:16px;color:#5d6375;font-weight:700}
.up .num b{color:#d9363e}.down .num b{color:#4a56d6}
.empty,.more{font-size:20px;color:#5d6375;padding:8px 16px;font-weight:700}
.note{font-size:18px;color:#5d6375;margin-top:22px;line-height:1.5}
.foot{background:#1f2230;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:22px 56px}
.foot b{font-size:28px;letter-spacing:.5px;white-space:nowrap}
.foot span{display:block;color:#aab0c4;font-size:18px;text-align:right;line-height:1.5}
.sample{position:absolute;right:56px;top:136px;transform:rotate(6deg);border:4px solid #d9363e;color:#d9363e;font-size:30px;font-weight:900;padding:4px 18px;border-radius:12px;background:rgba(255,255,255,.8)}
`

/**
 * 組出整張資訊圖的 HTML（寬 1080，高度依內容）。
 * @param {object} d  /api/meta/ranked/changes 的回應
 * @param {'zh'|'ja'} lang
 * @param {{species:(s)=>Promise<string|null>, item:(i)=>Promise<string|null>}} art 圖片轉 data URL
 */
export async function buildWeeklyChangesHtml(d, lang, art) {
  const t = WEEKLY_CHANGES_TEXT[lang]
  const mode = t.mode[d.battleMode] || d.battleMode
  const a = fmtDate(d.base.computedAt)
  const b = fmtDate(d.current.computedAt)
  const th = d.thresholdPoints
  const season = d.current.season && d.base.season && d.current.season !== d.base.season
    ? `${d.base.season} → ${d.current.season}` : d.current.season || ''
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>${CSS(t.font)}</style></head><body>
  <div class="wrap">
    <div class="top"><div class="brand"><div class="ball"></div>Poké Champions</div>${season ? `<div class="season">${esc(season)}</div>` : ''}</div>
    ${d.sample ? `<div class="sample">${esc(t.sample)}</div>` : ''}
    <h1>${esc(t.title(mode))}</h1>
    <div class="range"><b>${a} → ${b}</b><span>${esc(t.sub(d.top))}</span></div>
    ${await topItems(d.topItemChanges, lang, t, art)}
    ${await section(t.moves, d.moves, 'move', lang, t, th, art)}
    ${await section(t.items, d.items, 'item', lang, t, th, art)}
    <div class="note">${esc(t.note(th))}</div>
  </div>
  <div class="foot"><b>${SITE}</b><span>${esc(t.src)}${esc(d.sourceLabel || 'Pokémon Champions Battle Data')}<br>${esc(t.foot(a, b))}・${esc(t.unofficial)}</span></div>
  </body></html>`
}

