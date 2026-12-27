import { describe, expect, it } from 'vitest'
import { validLibrary, mergeLibrary, dropFolder } from '../teamLibrary'
import { analyzeLineup, repeatedSpecies } from '../teamComparison'
import { teamListQuery } from '../teamExplorer'

const guest = {
  folders:[{ id:'a', name:'Rain' }, { id:'b', name:'Tournament' }],
  favorites:[{code:'Alpha',folder:'a'}, {code:'Bravo',folder:'b'}, {code:'Charlie',folder:''}],
  compare:['Alpha','Bravo','Charlie'],
}
const cloud = {
  folders:[{ id:'b', name:'Rain' }],
  favorites:[{code:'Charlie',folder:'b'}],
  compare:['Delta','Alpha'],
}

describe('team library', () => {
  it('merges names, remaps folder IDs, preserves account assignments and never replaces comparison slots', () => {
    const result = mergeLibrary(cloud,guest)
    expect(result.counts).toEqual({ folders:1, saved:2, compare:1 })
    const { book } = result
    expect(validLibrary(book)).toBe(true)
    expect(book.favorites[0]).toEqual({ code:'Charlie', folder:'b' })
    expect(book.favorites[1].folder).toBe('b')
    expect(book.favorites[2].folder).toBe(book.folders[1].id)
    expect(book.compare).toEqual(['Delta','Alpha','Bravo'])
    expect(mergeLibrary(book,guest)).toBeNull()
    expect(cloud.folders).toHaveLength(1)
  })
  it('removing a folder preserves its saves, other assignments and the compare list', () => {
    const next = dropFolder(guest,'a')
    expect(next.favorites.map(f => f.folder)).toEqual(['','b',''])
    expect(next.compare).toEqual(guest.compare)
    expect(validLibrary(next)).toBe(true)
  })
  it('rejects invalid links, duplicate names, saved snapshots, and overfull comparisons', () => {
    expect(validLibrary({ ...guest, folders:[] })).toBe(false)
    expect(validLibrary({ ...guest, folders:[...guest.folders,{id:'c',name:'RAIN'}] })).toBe(false)
    expect(validLibrary({ ...guest, favorites:[...guest.favorites,guest.favorites[0]] })).toBe(false)
    expect(validLibrary({ ...guest, favorites:[{code:'A', folder:'',teamSnapshot:[]}] })).toBe(false)
    for (const compare of [['a','b','c','d'], ['a','a'], ['a,b'], [''],[null]]) {
      expect(validLibrary({ ...guest, compare })).toBe(false)
    }
  })
  it('retains saved filters on the way back from a detail page', () => {
    expect(teamListQuery({ saved:'a', tactic:'sun', format:'singles', user:'no' }))
      .toEqual({ saved:'a', tactic:'sun', format:'singles' })
  })
})

describe('comparison', () => {
  it('counts each species once per team, not each slot', () => {
    const mon = apiName => ({ pokemon:{apiName} })
    expect([...repeatedSpecies([[mon('a'),mon('a'),mon('b')],[mon('b'),mon('c')]])]).toEqual(['b'])
  })
  it('applies defensive abilities, excludes status moves and deduplicates attack types', () => {
    const member = { types:['electric'], moves:[{type:'normal',category:'STATUS'},{type:'electric',power:80}] }
    expect(analyzeLineup([member,member])).toMatchObject({ coverage:['electric'], weaknesses:[['ground',2]] })
    const flying = { ...member, ability:{name:'levitate'} }
    expect(analyzeLineup([member,flying]).weaknesses).toEqual([])
    expect(analyzeLineup([{ types:[] }]).incomplete).toBe(true)
  })
})
