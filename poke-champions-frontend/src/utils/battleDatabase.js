import { validBattle } from './battleLog'

// One transaction per operation. Never acknowledge a write before commit, even
// if the request itself succeeded (quota errors can arrive at the end).
const transact = (mode,operation) => recordTransaction('battles',mode,operation)
export function recordTransaction(name, mode, operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('poke-champions-'+name, 1)
    open.onupgradeneeded = () => open.result.createObjectStore(name, { keyPath: 'id' })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction(name, mode)
      let result, failure
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(failure || tx.error)
      db.close()
      try {
        operation(tx.objectStore(name), value => { result = value }, error => {
          failure = error
          tx.abort()
        })
      } catch (e) {
        failure = e
        tx.abort()
      }
    }
  })
}

export function listBattles() {
  return transact('readonly', (store, done) => {
    const request = store.getAll()
    request.onsuccess = () => done(request.result.sort((a, b) => b.playedAt - a.playedAt))
  })
}

function changeBattle(record, remove) {
  const data = JSON.parse(JSON.stringify(record))
  if (!validBattle(data)) throw new Error('invalid')
  return transact('readwrite', (store, done, fail) => {
    const request = store.get(data.id)
    request.onsuccess = () => {
      if ((request.result?.revision ?? 0) !== data.revision) return fail(new Error('conflict'))
      if (remove) store.delete(data.id)
      else {
        data.revision++
        store.put(data)
        done(data)
      }
    }
  })
}

export const saveBattle = record => changeBattle(record, false)
export const deleteBattle = record => changeBattle(record, true)

// Merge only missing IDs so restoring an older export cannot undo recent edits.
export function restoreBattles(records) {
  return transact('readwrite', (store, done) => {
    const request = store.getAllKeys()
    request.onsuccess = () => {
      const known = new Set(request.result)
      let added = 0
      for (const b of records) {
        if (known.has(b.id)) continue
        known.add(b.id)
        store.add(b)
        added++
      }
      done(added)
    }
  })
}
