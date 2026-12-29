/**
 * 與後端 MoveSyncService.toSlug 一致，用於對照 Limitless／聚合內的招式字串與圖鑑 `name`。
 */
export function moveNameToSlug(displayName) {
  if (displayName == null || displayName === '') return ''
  return String(displayName)
    .toLowerCase()
    .replace(/[''\u2019\u2018]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
