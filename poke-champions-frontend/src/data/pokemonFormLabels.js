/**
 * 型態名稱的補充資料。
 *
 * 後端名冊的日文名沒有型態資訊：メガシンカ、地區型態、ロトム各型態等的 japaneseName 和原型相同
 * （例如 garchomp 與 garchomp-mega 都是「ガブリアス」），直接拿來當詳情頁標題會有 100 組重複。
 * 中文與英文名大多已經帶型態（「超級烈咬陸鯊」「Mega Garchomp」），只有少數幾組重複。
 *
 * 這裡依 apiName 的結尾補上公式的型態名稱。之後後端的名稱補齊型態，就可以把對應的項目拿掉。
 * 只給詳情頁的標題、麵包屑與相關寶可夢連結使用（src/seo/pokemon.js 的 pokemonNameFor）。
 */

/** 日文：apiName 結尾 → 型態名稱（加在原名後面的括號裡） */
const JA_FORM_SUFFIX = [
  ['-alola', 'アローラのすがた'],
  ['-hisui', 'ヒスイのすがた'],
  ['-galar', 'ガラルのすがた'],
  ['-paldea-combat-breed', 'パルデアのすがた・コンバットしゅ'],
  ['-paldea-blaze-breed', 'パルデアのすがた・ブレイズしゅ'],
  ['-paldea-aqua-breed', 'パルデアのすがた・ウォーターしゅ'],
  ['-battle-bond', 'きずなへんげ'],
  ['-male', 'オスのすがた'],
  ['-female', 'メスのすがた'],
  ['-average', 'ふつうのサイズ'],
  ['-small', 'ちいさいサイズ'],
  ['-large', 'おおきいサイズ'],
  ['-super', 'とくだいサイズ'],
  ['-midday', 'まひるのすがた'],
  ['-midnight', 'まよなかのすがた'],
  ['-dusk', 'たそがれのすがた'],
  ['-amped', 'ハイなすがた'],
  ['-low-key', 'ローなすがた'],
  ['-family-of-four', '４ひきかぞく'],
  ['-family-of-three', '３びきかぞく'],
  ['-green-plumage', 'グリーンフェザー'],
  ['-yellow-plumage', 'イエローフェザー'],
  ['-curly', 'そったすがた'],
  ['-droopy', 'たれたすがた'],
  ['-stretchy', 'のびたすがた'],
  ['-zero', 'ナイーブフォルム'],
  ['-hero', 'マイティフォルム'],
]

/** 日文：整個名稱不同的型態 */
const JA_FULL_NAME = {
  'rotom-heat': 'ヒートロトム',
  'rotom-wash': 'ウォッシュロトム',
  'rotom-frost': 'フロストロトム',
  'rotom-fan': 'スピンロトム',
  'rotom-mow': 'カットロトム',
  'floette-eternal': 'フラエッテ（えいえんのはな）',
}

/** 中文、英文：名冊裡名稱重複的少數型態 */
const OTHER_FORM_SUFFIX = {
  'zh-TW': [
    ['-family-of-four', '四隻家庭'],
    ['-family-of-three', '三隻家庭'],
    ['-green-plumage', '綠羽毛'],
    ['-yellow-plumage', '黃羽毛'],
  ],
  en: [
    ['-family-of-four', 'Family of Four'],
    ['-family-of-three', 'Family of Three'],
    ['-green-plumage', 'Green Plumage'],
    ['-yellow-plumage', 'Yellow Plumage'],
  ],
}

/**
 * 把名冊裡的名稱補上型態。baseName 是該語言原本的名稱；不需要補時原樣回傳。
 */
export function withFormLabel(apiName, baseName, locale) {
  const api = String(apiName || '').toLowerCase()
  if (!baseName) return baseName

  if (locale === 'ja') {
    if (JA_FULL_NAME[api]) return JA_FULL_NAME[api]
    // メガシンカ：メガ＋原名，Ｘ／Ｙ／Ｚ 接在後面（メガリザードンＸ）
    const mega = api.match(/-mega(?:-([a-z]))?$/)
    if (mega) {
      // 名冊之後若已經帶「メガ」就不重複加；メガニウム本身以メガ開頭，要另外處理
      const alreadyMega = baseName.startsWith('メガ') && !api.startsWith('meganium')
      const letter = mega[1] ? String.fromCharCode(mega[1].toUpperCase().charCodeAt(0) + 0xfee0) : ''
      return alreadyMega ? baseName : `メガ${baseName}${letter}`
    }
    const form = JA_FORM_SUFFIX.find(([suffix]) => api.endsWith(suffix))
    return form && !baseName.includes('（') ? `${baseName}（${form[1]}）` : baseName
  }

  const form = (OTHER_FORM_SUFFIX[locale] || []).find(([suffix]) => api.endsWith(suffix))
  if (!form || /[（(]/.test(baseName)) return baseName
  return locale === 'en' ? `${baseName} (${form[1]})` : `${baseName}（${form[1]}）`
}
