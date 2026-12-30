// 比對鍵與需要的參數。翻譯可調整語序、重複使用同一參數，SEO 範本另用 %name%。
export function translationShape(value) {
  if (Array.isArray(value)) return value.map(translationShape)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, translationShape(item)]))
  }
  if (typeof value !== 'string') return typeof value
  // 每個複數分支都應有完整參數，不能讓另一個分支掩蓋缺漏。
  const forms = value.split('|').map(text => {
    const tokens = text.match(/\{[\w.-]+\}|%\w+%/g) || []
    return text.trim() ? ['text', ...new Set(tokens)].sort().join(' ') : 'empty'
  })
  return [...new Set(forms)].join(' | ')
}
