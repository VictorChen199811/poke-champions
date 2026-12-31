import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import {
  bestTextMatch,
  detectTeamCards,
  fieldCrops,
  iconScores,
  matchMoves,
  natureFromSolved,
  normalizeText,
  parseNumber,
  pointsFromSolved,
  rankSpeciesByStats,
  teamCardIconFeature,
} from '../teamScreen'
import { decodeFeature } from '../screenshotTeam'
import { readTeamScreens } from '../teamScreenImport'

const here = path.dirname(fileURLToPath(import.meta.url))
const readPng = (file) => {
  const png = PNG.sync.read(fs.readFileSync(path.join(here, 'fixtures', file)))
  return { width: png.width, height: png.height, data: png.data }
}
// 遊戲「隊伍」畫面（日文），iPhone 截圖縮到 1280 寬，玩家名稱已塗掉
const statusShot = readPng('team-screen-status-ja.png')
const abilityShot = readPng('team-screen-ability-ja.png')

it('在解碼期間取消匯入，不再啟動 OCR 或回傳隊伍', async () => {
  const controller = new AbortController()
  const scan = readTeamScreens([abilityShot], { allPokemon: [], allItems: [], signal: controller.signal })
  controller.abort()
  await expect(scan).rejects.toMatchObject({ name: 'AbortError' })
})

const roster = [
  { apiName: 'golisopod', hp: 75, attack: 125, defense: 140, specialAttack: 60, specialDefense: 90, speed: 40 },
  { apiName: 'corviknight', hp: 98, attack: 87, defense: 105, specialAttack: 53, specialDefense: 85, speed: 67 },
  { apiName: 'rotom-heat', hp: 50, attack: 65, defense: 107, specialAttack: 105, specialDefense: 107, speed: 86 },
  { apiName: 'rotom-wash', hp: 50, attack: 65, defense: 107, specialAttack: 105, specialDefense: 107, speed: 86 },
  { apiName: 'garchomp', hp: 108, attack: 130, defense: 95, specialAttack: 80, specialDefense: 85, speed: 102 },
  { apiName: 'primarina', hp: 80, attack: 74, defense: 74, specialAttack: 126, specialDefense: 116, speed: 60 },
  { apiName: 'baxcalibur', hp: 115, attack: 145, defense: 92, specialAttack: 75, specialDefense: 86, speed: 87 },
  { apiName: 'incineroar', hp: 95, attack: 115, defense: 90, specialAttack: 80, specialDefense: 90, speed: 60 },
  { apiName: 'dragapult', hp: 88, attack: 120, defense: 75, specialAttack: 100, specialDefense: 75, speed: 142 },
]

// 截圖上的數值（數值, 能力點），依 HP／攻擊／防禦／特攻／特防／速度
const STATUS = [
  [[180, 30], [194, 32], [160, 0], [72, 0], [114, 4], [60, 0]],
  [[205, 32], [107, 0], [172, 32], [65, 0], [107, 2], [87, 0]],
  [[157, 32], [76, 0], [127, 0], [161, 22], [139, 12], [106, 0]],
  [[215, 32], [150, 0], [154, 25], [90, 0], [105, 0], [131, 9]],
  [[187, 32], [84, 0], [112, 18], [178, 16], [136, 0], [80, 0]],
  [[222, 32], [216, 32], [112, 0], [85, 0], [108, 2], [107, 0]],
]
const KEYS = ['hp', 'attack', 'defense', 'specialAttack', 'specialDefense', 'speed']
const readsOf = (rows) => Object.fromEntries(KEYS.map((k, i) => [k, { value: rows[i][0], points: rows[i][1] }]))

describe('teamScreen', () => {
  it('finds the six cards and which tab is shown', () => {
    const status = detectTeamCards(statusShot)
    const ability = detectTeamCards(abilityShot)
    expect(status.screen).toBe('status')
    expect(ability.screen).toBe('ability')
    for (const { cards } of [status, ability]) {
      expect(cards).toHaveLength(6)
      // 由左到右、由上到下
      expect(cards[1].left).toBeGreaterThan(cards[0].left + cards[0].width * 0.8)
      expect(cards[2].top).toBeGreaterThan(cards[0].top + cards[0].height * 0.8)
      expect(cards[4].top).toBeGreaterThan(cards[2].top + cards[2].height * 0.8)
    }
  })

  it.each([['ability', abilityShot], ['status', statusShot]])('includes the pale top edge of %s cards in the OCR bounds', (screen, shot) => {
    const image = { ...shot, data: new Uint8ClampedArray(shot.data) }
    // 較淡的紫色標題帶仍屬於卡片，漏算這段會讓第一招和能力值的讀取框往下偏。
    for (const top of [146, 265, 384]) {
      for (const left of [215, 655]) {
        for (let y = top; y < top + 9; y++) {
          for (let x = left; x < left + 410; x++) {
            image.data.set([175, 166, 215, 255], (y * image.width + x) * 4)
          }
        }
      }
    }
    const detected = detectTeamCards(image)
    expect(detected.screen).toBe(screen)
    for (const [i, card] of detected.cards.entries()) {
      expect(Math.abs(card.top - [146, 265, 384][Math.floor(i / 2)])).toBeLessThanOrEqual(1)
      expect(Math.abs(card.height - 104)).toBeLessThanOrEqual(1)
    }
  })

  it('scales text crops to a readable height', () => {
    const { cards } = detectTeamCards(statusShot)
    const crops = fieldCrops(statusShot, cards[0], 'status')
    expect(Object.keys(crops)).toHaveLength(12)
    expect(crops.hpValue.height).toBeGreaterThanOrEqual(90)
    const textCrops = fieldCrops(abilityShot, detectTeamCards(abilityShot).cards[0], 'ability')
    expect(Object.keys(textCrops).sort()).toEqual(['ability', 'item', 'move1', 'move2', 'move3', 'move4'])
    // 白字變黑字：每塊都要有字
    for (const crop of Object.values(textCrops)) {
      let dark = 0
      for (let i = 0; i < crop.data.length; i += 4) if (crop.data[i] === 0) dark++
      expect(dark).toBeGreaterThan(20)
    }
  })

  it('works out species, nature and stat points from the stats tab', () => {
    const want = [
      ['golisopod', 'adamant'], ['corviknight', 'impish'], ['rotom-heat', 'modest'],
      ['garchomp', 'impish'], ['primarina', 'modest'], ['baxcalibur', 'adamant'],
    ]
    STATUS.forEach((rows, i) => {
      const rank = rankSpeciesByStats(readsOf(rows), roster)
      const [species, nature] = want[i]
      const top = rank.filter((r) => r.score === rank[0].score).map((r) => r.pokemon.apiName)
      expect(top).toContain(species)
      expect(natureFromSolved(rank[0].solved)).toBe(nature)
      expect(pointsFromSolved(rank[0].solved)).toEqual(Object.fromEntries(KEYS.map((k, j) => [k, rows[j][1]])))
    })
  })

  it('tolerates a misread digit and a missing stat point', () => {
    const reads = readsOf(STATUS[1])
    reads.attack = { value: parseNumber('1067'), points: 0 } // 107 多讀了一個 6
    reads.specialDefense = { value: 107, points: null }
    expect(rankSpeciesByStats(reads, roster)[0].pokemon.apiName).toBe('corviknight')
    expect(parseNumber(' 2 0 5\n')).toBe(205)
    expect(parseNumber('')).toBeNull()
  })

  it('matches noisy Japanese OCR text to the right names', () => {
    expect(normalizeText('ミラ ー ア ー マ ー')).toBe(normalizeText('ミラーアーマー'))
    const abilities = [{ name: 'mirror-armor', japaneseName: 'ミラーアーマー' }, { name: 'pressure', japaneseName: 'プレッシャー' }]
    expect(bestTextMatch('ミラ ー ア ー マ ー', abilities)?.entry.name).toBe('mirror-armor')
    const items = [
      { name: 'choice-scarf', japaneseName: 'こだわりスカーフ' },
      { name: 'focus-sash', japaneseName: 'きあいのタスキ' },
      { name: 'rocky-helmet', japaneseName: 'ゴツゴツメット' },
      { name: 'garchompite', japaneseName: 'ガブリアスナイト' },
    ]
    expect(bestTextMatch('き あ い の タ スキ', items)?.entry.name).toBe('focus-sash')
    expect(bestTextMatch('ゴツ ゴツ メッ ト', items)?.entry.name).toBe('rocky-helmet')
    expect(bestTextMatch('zzzz', items)).toBeNull()

    const learnable = [
      { name: 'earthquake', japaneseName: 'じしん' },
      { name: 'poison-jab', japaneseName: 'どくづき' },
      { name: 'stealth-rock', japaneseName: 'ステルスロック' },
      { name: 'dragon-tail', japaneseName: 'ドラゴンテール' },
      { name: 'dragon-claw', japaneseName: 'ドラゴンクロー' },
      { name: 'stone-edge', japaneseName: 'ストーンエッジ' },
    ]
    const moves = matchMoves(['じじ ん', 'どく つづ つき', 'ステ ルス ロッ ク', 'ドラ ゴン テー ル'], learnable)
    expect(moves.map((m) => m?.name)).toEqual(['earthquake', 'poison-jab', 'stealth-rock', 'dragon-tail'])
    // 讀不出來的格子留空，同一招不會出現兩次
    const partial = matchMoves(['じしん', '', 'じしん', '???'], learnable)
    expect(partial[0]?.name).toBe('earthquake')
    expect(partial.slice(1).every((m) => m?.name !== 'earthquake')).toBe(true)
  })

  it('narrows the icon down to the right Pokémon', () => {
    const featureFile = JSON.parse(fs.readFileSync(path.join(here, '../../../public/data/champions-icon-features.json'), 'utf8'))
    const library = featureFile.items.map(([id, near, red]) => ({
      id,
      feature: { near: decodeFeature(near, featureFile.size), red: decodeFeature(red, featureFile.size) },
    }))
    const { cards } = detectTeamCards(abilityShot)
    const ids = ['golisopod', 'corviknight', 'rotom-heat', 'garchomp', 'primarina', 'baxcalibur']
    const top5 = cards.map((card) => [...iconScores(teamCardIconFeature(abilityShot, card), library)]
      .sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id]) => id))
    const hits = ids.filter((id, i) => top5[i].includes(id)).length
    expect(hits).toBeGreaterThanOrEqual(5)
  })
})
