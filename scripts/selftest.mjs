#!/usr/bin/env node
/*
 * 英语口语工坊 · 自检
 *   node scripts/selftest.mjs [数据目录]
 *
 * 检查：数据文件、客户端注册顺序、语音 worker 能否启动。
 * 不依赖 DSH 宿主，可在普通 Node 下运行。
 */
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')
const dataRoot = resolve(process.argv[2] || join(homedir(), 'Library/Application Support/dsh-desktop/harness/english-voice'))

let failures = 0
function check(name, condition, detail = '') {
  if (condition) {
    console.log(`  ✓ ${name}`)
  } else {
    failures += 1
    console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`)
  }
}

console.log('== 数据文件 ==')
const voicesData = JSON.parse(readFileSync(join(packageRoot, 'data/voices.json'), 'utf8'))
check('engines 有 3 种引擎', voicesData.engines.length === 3)
check('voices 非空', voicesData.voices.length >= 15)
const engineIds = new Set(voicesData.engines.map((engine) => engine.id))
check('所有音色属于已知引擎', voicesData.voices.every((voice) => engineIds.has(voice.engine)))
check('有美式英语音色', voicesData.voices.some((voice) => voice.engine === 'kokoro' && voice.id.startsWith('a')))
check('有对话示例', Array.isArray(voicesData.dialogueSamples) && voicesData.dialogueSamples.length >= 3)

console.log('== 客户端注册 ==')
const registrations = []
const desktop = []
const React = {
  createElement: (...args) => ({ type: 'el', args }),
  useState: () => [null, () => {}],
  useEffect: () => {},
  useRef: () => ({ current: null }),
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
}
const ctx = {
  desktopWorkbenches: {
    register(spec, component) {
      desktop.push({ spec, component })
      return () => {}
    },
  },
  get(name) {
    if (name === 'slots') {
      return {
        register(spec, component) {
          registrations.push({ spec, component })
          return () => {}
        },
      }
    }
    if (name === 'desktopWorkbenches') {
      return {
        register(spec, component) {
          desktop.push({ spec, component })
          return () => {}
        },
      }
    }
    if (name === 'uiWorkspace') return { pickDirectory: async () => null }
    return undefined
  },
  effect(fn) { fn() },
}
let loaded = null
globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory }) {
      const module = factory((name) => {
        if (name === 'react') return React
        throw new Error('unexpected require: ' + name)
      })
      loaded = { id, module }
    },
  },
}
await import('../lib/client.js')
check('模块 id 正确', loaded?.id === 'dsh-english-voice', String(loaded?.id))
check('导出 apply', typeof loaded?.module?.apply === 'function')
loaded.module.apply(ctx)
const sidebar = registrations.find((entry) => entry.spec.name === 'sidebar.panellist')
check('注册左侧栏入口', Boolean(sidebar))
check('左侧栏 id 为 english-voice', sidebar?.spec.id === 'english-voice')
check('左侧栏 order=40（Vibe 是 30）', sidebar?.spec.order === 40, String(sidebar?.spec.order))
const main = registrations.find((entry) => entry.spec.name === 'main')
check('注册主面板 main 槽位', main?.spec.key === 'english-voice')
check('注册 Desktop 工作台', desktop.length === 1 && desktop[0].spec.title === '英语口语工坊')

console.log('== 语音引擎 ==')
const { VoiceEngine, engineLayout, pathExists } = await import('../lib/engine.js')
const layout = engineLayout({ root: dataRoot, ffmpeg: process.env.EVW_FFMPEG || null })
check('Python 解释器存在', Boolean(layout.python), String(layout.python))
check('Kokoro 模型存在', pathExists(layout.modelFile), layout.modelFile)
check('音色文件存在', pathExists(layout.voicesFile), layout.voicesFile)
check('ffmpeg 存在', Boolean(layout.ffmpeg), String(layout.ffmpeg))
const engine = new VoiceEngine({ root: dataRoot, ffmpeg: layout.ffmpeg })
try {
  const capabilities = await Promise.race([
    engine.capabilities(),
    new Promise((_, reject) => setTimeout(() => reject(new Error('worker 启动超时')), 30000)),
  ])
  check('worker 可启动', Boolean(capabilities))
  check('Kokoro 就绪', Boolean(capabilities?.kokoro?.ready))
  check('Edge 可用', Boolean(capabilities?.edge?.ready))
  check('say 可用', Boolean(capabilities?.say?.ready))
  const tempDir = await mkdtemp(join(tmpdir(), 'evw-selftest-'))
  try {
    const meta = await engine.synthesizeDialogue({
      engine: 'say',
      speed: 1,
      outDir: tempDir,
      segments: [
        { speaker: 'A', name: 'Emma', voice: 'Samantha', text: 'Hi, could I get a coffee, please?' },
        { speaker: 'B', name: 'Alex', voice: 'Ralph', text: 'Sure. Hot or iced?' },
        { speaker: 'A', name: 'Emma', voice: 'Samantha', text: 'Iced, please.' },
      ],
    })
    check('对话合成：2 个角色 3 句', meta.mode === 'dialogue' && meta.speakers.length === 2 && meta.lines.length === 3)
    check('对话音频已生成', pathExists(join(tempDir, 'audio', 'full.mp3')))
    check('对话句子有独立片段', meta.lines.every((line) => pathExists(join(tempDir, line.file))))
  } finally {
    await rm(tempDir, { recursive: true, force: true })
  }
} catch (error) {
  check('worker 可启动', false, error.message)
} finally {
  engine.dispose()
}

console.log('')
if (failures > 0) {
  console.error(`自检失败：${failures} 项`)
  process.exit(1)
}
console.log('自检全部通过')
