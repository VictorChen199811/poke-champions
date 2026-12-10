// 後台「PLAKORO 官方資料」頁的待辦整理（不碰畫面與網路，方便測試）。
// 資料是 plakoro-battle/src/data 的 JSON，建置時打包進來，所以反映的是目前上線的版本。

/** 還需要人工補的資料：缺晶片構成的商品、還沒確認的晶片、缺翻譯的 FAQ */
export function dataTodos({ products, chips, faq, faqTranslations }) {
  const packs = chips.randomPacks ?? {}
  const unverified = [
    ...Object.entries(chips.products),
    ...Object.entries(packs).flatMap(([id, pack]) => Object.entries(pack.contents).map(([name, c]) => [`${id}:${name}`, c])),
  ].filter(([, c]) => !c.verified).map(([id]) => id)
  return {
    // 周邊（收納盒、骰盤）沒有晶片
    missingChips: products.products.filter((p) => p.category !== 'goods' && !chips.products[p.id] && !packs[p.id]),
    unverifiedChips: unverified,
    missingFaq: Object.entries(faqTranslations).map(([locale, tr]) => ({
      locale,
      count: faq.items.filter((i) => !(tr[i.id]?.question && tr[i.id]?.answer)).length,
    })),
  }
}
