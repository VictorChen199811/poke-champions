import { describe, it, expect } from 'vitest'
import { resolve } from 'node:path'
import { collectIconNames, iconNamesInSource, iconFontUrl } from '../../../scripts/materialIcons.mjs'

describe('圖示字型只下載用到的圖示', () => {
  it('從 template 文字與引號字串找出圖示名稱', () => {
    const src = `<span class="material-symbols-rounded">expand_more</span>
      const tabs = [{ icon: 'home' }, { icon: "groups" }]
      const label = 'not_an_icon_name'`
    expect([...iconNamesInSource(src)].sort()).toEqual(['expand_more', 'groups', 'home'])
  })

  it('網站實際用到的圖示都在清單裡', () => {
    const names = collectIconNames([resolve(__dirname, '../..')])
    for (const n of ['home', 'expand_more', 'arrow_forward', 'groups', 'summarize', 'feed', 'emoji_events', 'menu_book']) {
      expect(names).toContain(n)
    }
  })

  it('icon_names 依字母排序（Google Fonts 的要求）', () => {
    const names = collectIconNames([resolve(__dirname, '../..')])
    expect(names).toEqual([...names].sort())
    expect(iconFontUrl(['add', 'home'])).toContain('&icon_names=add,home&display=block')
  })
})
