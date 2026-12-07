// 對戰音效與震動。音效用 Web Audio 現場合成，不用下載任何檔案。
// 預設關閉；開關記在瀏覽器裡。瀏覽器規定要使用者操作過頁面才能出聲，所以在按下開關或出招時才建立音訊。
import { ref, watch } from 'vue'

const STORAGE_KEY = 'plakoro-sound'
function load() {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'on'
  } catch {
    return false
  }
}
export const soundOn = ref(load())
watch(soundOn, (on) => {
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off')
  } catch {
    // 記不住也不影響使用
  }
  if (on) play('ok')
})

let ctx = null
function audio() {
  const Ctor = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)
  if (!Ctor) return null
  ctx ??= new Ctor()
  if (ctx.state === 'suspended') ctx.resume().catch(() => {})
  return ctx
}

/** 一個音：頻率從 from 滑到 to，音量很快衰減 */
function tone(ac, { from, to = from, at = 0, length = 0.12, type = 'sine', volume = 0.18 }) {
  const start = ac.currentTime + at
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(from, start)
  osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), start + length)
  gain.gain.setValueAtTime(volume, start)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length)
  osc.connect(gain).connect(ac.destination)
  osc.start(start)
  osc.stop(start + length + 0.02)
}

/** 一小段雜音（骰子碰撞、打擊） */
function noise(ac, { at = 0, length = 0.05, volume = 0.2, cutoff = 2500 }) {
  const start = ac.currentTime + at
  const frames = Math.max(1, Math.floor(ac.sampleRate * length))
  const buffer = ac.createBuffer(1, frames, ac.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames)
  const src = ac.createBufferSource()
  const filter = ac.createBiquadFilter()
  const gain = ac.createGain()
  src.buffer = buffer
  filter.type = 'lowpass'
  filter.frequency.value = cutoff
  gain.gain.value = volume
  src.connect(filter).connect(gain).connect(ac.destination)
  src.start(start)
}

const SOUNDS = {
  // 骰子滾動時的一下碰撞
  tick: (ac) => noise(ac, { length: 0.03, volume: 0.1, cutoff: 3500 }),
  // 骰子停下
  land: (ac) => { noise(ac, { length: 0.06, volume: 0.22, cutoff: 1800 }); tone(ac, { from: 220, to: 140, length: 0.08, type: 'triangle', volume: 0.12 }) },
  // 能量格填上
  fill: (ac) => tone(ac, { from: 660, to: 880, length: 0.09, type: 'triangle', volume: 0.12 }),
  ok: (ac) => { tone(ac, { from: 523, length: 0.1, type: 'triangle' }); tone(ac, { from: 784, at: 0.09, length: 0.18, type: 'triangle' }) },
  fail: (ac) => tone(ac, { from: 220, to: 110, length: 0.3, type: 'sawtooth', volume: 0.1 }),
  // 角色骰觸發效果
  trigger: (ac) => { tone(ac, { from: 784, length: 0.08, type: 'square', volume: 0.08 }); tone(ac, { from: 1047, at: 0.07, length: 0.16, type: 'square', volume: 0.08 }) },
  card: (ac) => noise(ac, { length: 0.09, volume: 0.12, cutoff: 900 }),
  hit: (ac) => { noise(ac, { length: 0.16, volume: 0.35, cutoff: 1200 }); tone(ac, { from: 160, to: 50, length: 0.2, type: 'sine', volume: 0.3 }) },
  heal: (ac) => { tone(ac, { from: 440, to: 660, length: 0.18, volume: 0.12 }); tone(ac, { from: 660, to: 990, at: 0.12, length: 0.2, volume: 0.1 }) },
  ko: (ac) => { tone(ac, { from: 330, to: 60, length: 0.6, type: 'sawtooth', volume: 0.14 }); noise(ac, { at: 0.05, length: 0.3, volume: 0.25, cutoff: 700 }) },
  win: (ac) => [523, 659, 784, 1047].forEach((f, i) => tone(ac, { from: f, at: i * 0.11, length: 0.2, type: 'triangle' })),
}
const VIBRATION = { hit: 60, ko: [80, 60, 160], land: 12, trigger: 25 }

/** 播一個音效（開關關著、或瀏覽器不支援時什麼都不做） */
export function play(name) {
  if (!soundOn.value) return
  try {
    const ac = audio()
    if (ac) SOUNDS[name]?.(ac)
    if (VIBRATION[name] && typeof navigator !== 'undefined') navigator.vibrate?.(VIBRATION[name])
  } catch {
    // 音效出錯不該影響對戰
  }
}
