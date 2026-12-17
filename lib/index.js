/*
 * English Voice Workbench · Host 端
 *
 * 输入一段英文 → 生成可供学习的美式英语口语音频。
 * 三种引擎：本地 Kokoro-82M（推荐）/ Edge 免费神经语音 / macOS say。
 */
import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { VoiceEngine, engineLayout, pathExists } from './engine.js'

const PACKAGE_NAME = 'dsh-english-voice'
const API_PREFIX = '/api/dsh-english-voice'
const META_FILE = 'meta.json'
const STATE_FILE = 'state.json'
const VERSION = '0.2.1'
const MAX_TEXT = 6000
const MAX_DIALOGUE_LINES = 60
const MAX_DIALOGUE_TEXT = 10000
const DEFAULT_LIBRARY = join(homedir(), 'Documents', '英语口语音频')

const DATA = JSON.parse(readFileSync(new URL('../data/voices.json', import.meta.url), 'utf8'))
const ENGINES = new Map(DATA.engines.map((item) => [item.id, item]))
const VOICES = new Map(DATA.voices.map((item) => [item.id, item]))

export const name = PACKAGE_NAME
export const inject = ['connection']
export const Config = Schema.object({
  root: Schema.string().required(),
  ffmpeg: Schema.string(),
  python: Schema.string(),
  engineDir: Schema.string(),
  modelsDir: Schema.string(),
  library: Schema.string(),
})

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store' } })

class ApiError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}

const fail = (error) => {
  if (error instanceof ApiError) return json({ error: error.message, code: error.code }, error.status)
  return json({ error: error instanceof Error ? error.message : String(error), code: 'IO_ERROR' }, 500)
}

const clean = (value, max = 200) =>
  String(value == null ? '' : value).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max)

function clampSpeed(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0.95
  return Math.round(Math.min(1.4, Math.max(0.6, number)) * 100) / 100
}

function slugify(text) {
  const slug = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'english'
}

function stamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}${pad(date.getMinutes())}`,
  }
}

async function atomicWrite(path, content) {
  const temp = `${path}.tmp-${process.pid}-${Date.now()}`
  await writeFile(temp, content, 'utf8')
  const { rename } = await import('node:fs/promises')
  await rename(temp, path)
}

function summarize(meta, folder) {
  const speakers = Array.isArray(meta.speakers)
    ? meta.speakers.map((item) => ({ key: item.key, name: item.name, voice: item.voice, gender: item.gender || '' }))
    : []
  return {
    id: meta.id,
    title: meta.title,
    mode: meta.mode === 'dialogue' ? 'dialogue' : 'single',
    engine: meta.engine,
    voice: meta.voice || null,
    speakers,
    speakerCount: speakers.length,
    speed: meta.speed,
    durationSec: meta.durationSec,
    sentenceCount: meta.sentenceCount || meta.lineCount || 0,
    createdAt: meta.createdAt,
    text: meta.text,
    fullFile: meta.fullFile,
    folder,
  }
}

// ---------------------------------------------------------------------------
// 存储
// ---------------------------------------------------------------------------

function createStore(config) {
  const dataDir = resolve(config.root)
  const statePath = join(dataDir, STATE_FILE)
  const configLibrary = config.library ? resolve(config.library) : null
  let state = {
    libraryRoot: null,
    defaultEngine: 'kokoro',
    defaultVoice: 'af_heart',
    defaultSpeed: 0.95,
  }
  let loaded = false

  async function ensureLoaded() {
    if (loaded) return
    try {
      const raw = JSON.parse(await readFile(statePath, 'utf8'))
      if (raw && typeof raw === 'object') {
        state = {
          libraryRoot: typeof raw.libraryRoot === 'string' ? raw.libraryRoot : null,
          defaultEngine: ENGINES.has(raw.defaultEngine) ? raw.defaultEngine : 'kokoro',
          defaultVoice: VOICES.has(raw.defaultVoice) ? raw.defaultVoice : 'af_heart',
          defaultSpeed: clampSpeed(raw.defaultSpeed),
        }
      }
    } catch { /* 首次运行 */ }
    loaded = true
  }

  async function saveState() {
    await mkdir(dataDir, { recursive: true })
    await atomicWrite(statePath, `${JSON.stringify(state, null, 2)}\n`)
  }

  async function currentLibrary() {
    await ensureLoaded()
    return state.libraryRoot || configLibrary || DEFAULT_LIBRARY
  }

  async function ensureLibrary() {
    const root = await currentLibrary()
    await mkdir(root, { recursive: true })
    return root
  }

  async function setLibrary(path, { mustExist = true } = {}) {
    if (typeof path !== 'string' || !isAbsolute(path)) {
      throw new ApiError('INVALID_INPUT', '资料目录必须是绝对路径')
    }
    const target = resolve(path)
    if (mustExist) {
      let info
      try { info = await stat(target) } catch { throw new ApiError('INVALID_INPUT', '这个目录不存在，请重新选择') }
      if (!info.isDirectory()) throw new ApiError('INVALID_INPUT', '请选择一个文件夹')
    } else {
      await mkdir(target, { recursive: true })
    }
    await ensureLoaded()
    state = { ...state, libraryRoot: target }
    await saveState()
    return target
  }

  async function setDefaults(patch) {
    await ensureLoaded()
    const next = { ...state }
    if (patch.defaultEngine !== undefined) {
      if (!ENGINES.has(patch.defaultEngine)) throw new ApiError('INVALID_INPUT', '未知的语音引擎')
      next.defaultEngine = patch.defaultEngine
    }
    if (patch.defaultVoice !== undefined) {
      const voice = VOICES.get(String(patch.defaultVoice))
      if (!voice) throw new ApiError('INVALID_INPUT', '未知的音色')
      next.defaultVoice = voice.id
    }
    if (patch.defaultSpeed !== undefined) next.defaultSpeed = clampSpeed(patch.defaultSpeed)
    state = next
    await saveState()
    return state
  }

  function itemFolder(root, id) {
    const safe = clean(id, 120)
    if (!safe || safe.includes('/') || safe.includes('\\') || safe.startsWith('.')) {
      throw new ApiError('INVALID_INPUT', '音频 id 不合法', 400)
    }
    const folder = join(root, safe)
    const rel = folder.slice(root.length)
    if (!folder.startsWith(root + sep) && rel !== '') throw new ApiError('INVALID_INPUT', '音频路径不合法')
    return folder
  }

  async function listItems() {
    const root = await currentLibrary()
    let names = []
    try { names = await readdir(root) } catch { return [] }
    const items = []
    for (const entry of names) {
      if (entry.startsWith('.')) continue
      try {
        const folder = join(root, entry)
        const info = await stat(folder)
        if (!info.isDirectory()) continue
        const meta = JSON.parse(await readFile(join(folder, META_FILE), 'utf8'))
        if (!meta || typeof meta !== 'object') continue
        items.push({
          ...summarize(meta, folder),
          folder,
        })
      } catch { /* 跳过非音频目录 */ }
    }
    items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    return items
  }

  async function loadItem(id) {
    const root = await currentLibrary()
    const folder = itemFolder(root, id)
    let meta
    try {
      meta = JSON.parse(await readFile(join(folder, META_FILE), 'utf8'))
    } catch {
      throw new ApiError('NOT_FOUND', '没有找到这条音频，可能已被移动或删除', 404)
    }
    return {
      ...summarize(meta, folder),
      sentences: Array.isArray(meta.sentences) ? meta.sentences : [],
      lines: Array.isArray(meta.lines) ? meta.lines : [],
      speakers: Array.isArray(meta.speakers) ? meta.speakers : [],
    }
  }

  async function createItemFolder(text) {
    const root = await ensureLibrary()
    const { date, time } = stamp()
    const base = `${date}_${time}_${slugify(text)}`
    for (let index = 0; index < 200; index += 1) {
      const name = index === 0 ? base : `${base}-${index + 1}`
      const folder = join(root, name)
      try {
        await stat(folder)
      } catch {
        await mkdir(folder, { recursive: true })
        return { folder, id: name, root }
      }
    }
    throw new ApiError('IO_ERROR', '无法创建音频文件夹', 500)
  }

  async function deleteItem(id) {
    const root = await currentLibrary()
    const folder = itemFolder(root, id)
    await rm(folder, { recursive: true, force: true })
    return { id }
  }

  async function openFolder(id) {
    const root = await currentLibrary()
    const folder = id ? itemFolder(root, id) : root
    if (!pathExists(folder)) throw new ApiError('NOT_FOUND', '文件夹还不存在', 404)
    spawn('/usr/bin/open', [folder], { detached: true, stdio: 'ignore' }).unref()
    return { folder }
  }

  return {
    dataDir,
    ensureLoaded,
    currentLibrary,
    ensureLibrary,
    setLibrary,
    setDefaults,
    listItems,
    loadItem,
    createItemFolder,
    deleteItem,
    openFolder,
    state: () => state,
  }
}

// ---------------------------------------------------------------------------
// 任务队列
// ---------------------------------------------------------------------------

function createJobRunner() {
  const jobs = new Map()
  let counter = 0

  function cleanup() {
    const now = Date.now()
    for (const [id, job] of jobs) {
      if (now - job.startedAt > 60 * 60 * 1000) jobs.delete(id)
    }
  }

  function start(kind, runner) {
    cleanup()
    const id = `${Date.now().toString(36)}-${(counter += 1).toString(36)}-${randomUUID().slice(0, 6)}`
    const job = {
      id,
      kind,
      status: 'running',
      progress: 0,
      stage: '准备中…',
      startedAt: Date.now(),
      finishedAt: null,
      result: null,
      error: null,
      code: null,
      controller: new AbortController(),
      folder: null,
    }
    jobs.set(id, job)
    runner(job).then((result) => {
      job.status = 'done'
      job.progress = 1
      job.stage = '完成'
      job.result = result || null
      job.finishedAt = Date.now()
    }).catch((error) => {
      const cancelled = job.controller.signal.aborted
      job.status = cancelled ? 'cancelled' : 'error'
      job.error = cancelled ? '已取消' : (error instanceof Error ? error.message : String(error))
      job.code = cancelled ? 'CANCELLED' : (error && error.code) || 'SYNTH_FAILED'
      job.finishedAt = Date.now()
    })
    return job
  }

  function view(job) {
    return {
      id: job.id,
      kind: job.kind,
      status: job.status,
      progress: Math.max(0, Math.min(1, Number(job.progress) || 0)),
      stage: job.stage || '',
      startedAt: job.startedAt,
      elapsedMs: Date.now() - job.startedAt,
      result: job.result,
      error: job.error,
      code: job.code,
    }
  }

  function get(id) {
    return jobs.get(clean(id, 120))
  }

  function cancel(id) {
    const job = get(id)
    if (!job) throw new ApiError('NOT_FOUND', '任务不存在', 404)
    if (job.status === 'running') {
      job.stage = '正在取消…'
      job.controller.abort()
    }
    return view(job)
  }

  return { start, get, view, cancel }
}

// ---------------------------------------------------------------------------
// 合成入口（面板与 Agent 工具共用）
// ---------------------------------------------------------------------------

function startSynthesis({ store, engine, jobs, input }) {
  const text = String(input.text || '').trim()
  if (!text) throw new ApiError('INVALID_INPUT', '请输入要朗读的英文内容')
  if (text.length > MAX_TEXT) throw new ApiError('INVALID_INPUT', `文本太长（${text.length} 字符），请控制在 ${MAX_TEXT} 字符以内`)
  const engineId = input.engine && ENGINES.has(input.engine) ? input.engine : 'auto'
  const voice = input.voice && VOICES.has(String(input.voice)) ? String(input.voice) : null
  const speed = clampSpeed(input.speed)
  const title = clean(input.title, 80)

  const job = jobs.start('synth', async (jobRef) => {
    const { folder, id } = await store.createItemFolder(text)
    jobRef.folder = folder
    jobRef.stage = '准备文本…'
    try {
      const meta = await engine.synthesize({
        text,
        engine: engineId,
        voice,
        speed,
        outDir: folder,
        signal: jobRef.controller.signal,
        onProgress: (progress, stage) => {
          jobRef.progress = progress
          jobRef.stage = stage
        },
      })
      const finalMeta = {
        id,
        ...meta,
        engine: meta.engine,
        voice: meta.voice,
        speed,
        title: title || meta.title,
        text,
        createdAt: new Date().toISOString(),
      }
      await writeFile(join(folder, META_FILE), `${JSON.stringify(finalMeta, null, 2)}\n`, 'utf8')
      jobRef.progress = 1
      jobRef.stage = '完成'
      return summarize(finalMeta, folder)
    } catch (error) {
      // 失败/取消时清掉半成品文件夹，避免资料目录里留下垃圾
      await rm(folder, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  })
  return { jobId: job.id }
}

function normaliseDialogueInput(input) {
  const speakers = Array.isArray(input.speakers) ? input.speakers : []
  const lines = Array.isArray(input.lines) ? input.lines : []
  if (speakers.length < 2) throw new ApiError('INVALID_INPUT', '多人对话至少需要 2 个角色')
  if (speakers.length > 8) throw new ApiError('INVALID_INPUT', '一次最多支持 8 个角色')
  const list = []
  const keys = new Set()
  const voices = new Set()
  for (const raw of speakers) {
    if (!raw || typeof raw !== 'object') throw new ApiError('INVALID_INPUT', '角色配置不正确')
    const key = clean(raw.key, 16)
    const name = clean(raw.name || key, 40)
    const voice = clean(raw.voice, 64)
    if (!key) throw new ApiError('INVALID_INPUT', '角色缺少标识（A/B/C…）')
    if (keys.has(key)) throw new ApiError('INVALID_INPUT', `角色 ${key} 重复`)
    if (!voice) throw new ApiError('INVALID_INPUT', `角色 ${name} 还没有选择音色`)
    if (voices.has(voice)) throw new ApiError('INVALID_INPUT', `角色 ${name} 和另一个角色用了相同音色，请为每个人换一个不同的音色`)
    keys.add(key)
    voices.add(voice)
    list.push({ key, name, voice })
  }
  if (lines.length < 2) throw new ApiError('INVALID_INPUT', '多人对话至少需要 2 句台词')
  if (lines.length > MAX_DIALOGUE_LINES) throw new ApiError('INVALID_INPUT', `台词太多（${lines.length} 句），一次最多 ${MAX_DIALOGUE_LINES} 句`)
  const parsed = []
  let total = 0
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index]
    if (!raw || typeof raw !== 'object') throw new ApiError('INVALID_INPUT', `第 ${index + 1} 句台词格式不正确`)
    const speaker = clean(raw.speaker, 16)
    const text = String(raw.text == null ? '' : raw.text).trim()
    if (!speaker || !keys.has(speaker)) throw new ApiError('INVALID_INPUT', `第 ${index + 1} 句的说话人 ${speaker || '（空）'} 未在角色列表里定义`)
    if (!text) throw new ApiError('INVALID_INPUT', `第 ${index + 1} 句台词为空`)
    total += text.length
    parsed.push({ speaker, text })
  }
  if (total > MAX_DIALOGUE_TEXT) throw new ApiError('INVALID_INPUT', `对话文本太长（${total} 字符），请控制在 ${MAX_DIALOGUE_TEXT} 字符以内`)
  return { speakers: list, lines: parsed }
}

function startDialogue({ store, engine, jobs, input }) {
  const { speakers, lines } = normaliseDialogueInput(input || {})
  const engineId = input.engine && ENGINES.has(input.engine) ? input.engine : 'auto'
  const speed = clampSpeed(input.speed)
  const title = clean(input.title, 80)
  const scriptText = lines.map((line) => `${line.speaker}: ${line.text}`).join('\n')

  const job = jobs.start('dialogue', async (jobRef) => {
    const { folder, id } = await store.createItemFolder(title || scriptText)
    jobRef.folder = folder
    jobRef.stage = '准备对话…'
    try {
      const segments = lines.map((line) => {
        const speaker = speakers.find((item) => item.key === line.speaker)
        return { speaker: line.speaker, name: speaker.name, voice: speaker.voice, text: line.text }
      })
      const meta = await engine.synthesizeDialogue({
        segments,
        engine: engineId,
        speed,
        outDir: folder,
        signal: jobRef.controller.signal,
        onProgress: (progress, stage) => {
          jobRef.progress = progress
          jobRef.stage = stage
        },
      })
      const finalMeta = {
        id,
        ...meta,
        mode: 'dialogue',
        engine: meta.engine,
        speed,
        title: title || meta.title,
        text: scriptText,
        speakers: Array.isArray(meta.speakers) && meta.speakers.length ? meta.speakers : speakers,
        createdAt: new Date().toISOString(),
      }
      await writeFile(join(folder, META_FILE), `${JSON.stringify(finalMeta, null, 2)}\n`, 'utf8')
      jobRef.progress = 1
      jobRef.stage = '完成'
      return summarize(finalMeta, folder)
    } catch (error) {
      await rm(folder, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  })
  return { jobId: job.id }
}

// ---------------------------------------------------------------------------
// HTTP 路由
// ---------------------------------------------------------------------------

function registerRoutes(ctx, { store, engine, jobs, config }) {
  const route = (path, methods, handler) => {
    ctx.connection.fetch.register({
      path: `${API_PREFIX}${path}`,
      methods,
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          return await handler(request)
        } catch (error) {
          return fail(error)
        }
      },
    })
  }

  route('/state', ['GET'], async () => {
    await store.ensureLoaded()
    const readiness = await engine.checkReadiness({ probe: true })
    const libraryRoot = await store.currentLibrary()
    const items = await store.listItems()
    const defaults = store.state()
    const catalog = await engineCatalog(engine)
    return json({
      version: VERSION,
      dialogue: true,
      ready: readiness.ready,
      reason: readiness.reason || null,
      engine: {
        python: readiness.python,
        ffmpeg: readiness.ffmpeg,
        kokoroReady: readiness.kokoroReady,
        capabilities: readiness.capabilities || null,
        modelsDir: readiness.modelsDir,
      },
      libraryRoot,
      libraryExists: pathExists(libraryRoot),
      itemCount: items.length,
      defaults: {
        engine: defaults.defaultEngine,
        voice: defaults.defaultVoice,
        speed: defaults.defaultSpeed,
      },
      engines: catalog.engines,
      voices: catalog.voices,
      sampleText: DATA.sampleText,
      samples: DATA.samples,
      dialogueSamples: DATA.dialogueSamples || [],
    })
  })

  route('/config', ['POST', 'GET'], async (request) => {
    if (request.method === 'GET') {
      await store.ensureLoaded()
      return json({ ...store.state(), libraryRoot: await store.currentLibrary() })
    }
    const body = await request.json().catch(() => ({}))
    let libraryRoot = null
    if (body?.libraryRoot !== undefined) {
      libraryRoot = await store.setLibrary(body.libraryRoot, { mustExist: true })
    }
    const defaults = await store.setDefaults({
      defaultEngine: body?.defaultEngine,
      defaultVoice: body?.defaultVoice,
      defaultSpeed: body?.defaultSpeed,
    })
    return json({ libraryRoot: libraryRoot || (await store.currentLibrary()), defaults })
  })

  route('/library', ['GET'], async () => {
    const items = await store.listItems()
    return json({ items, libraryRoot: await store.currentLibrary() })
  })

  route('/item', ['GET'], async (request) => {
    const id = new URL(request.url).searchParams.get('id') || ''
    const item = await store.loadItem(id)
    return json(item)
  })

  route('/voices', ['GET'], async () => json(await engineCatalog(engine)))

  route('/synthesize', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({}))
    const result = startSynthesis({ store, engine, jobs, input: body || {} })
    return json(result, 202)
  })

  route('/dialogue', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({}))
    const result = startDialogue({ store, engine, jobs, input: body || {} })
    return json(result, 202)
  })

  route('/job-status', ['GET'], async (request) => {
    const id = new URL(request.url).searchParams.get('id') || ''
    const job = jobs.get(id)
    if (!job) throw new ApiError('NOT_FOUND', '任务不存在或已过期', 404)
    return json(jobs.view(job))
  })

  route('/job-cancel', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({}))
    return json(jobs.cancel(body?.id))
  })

  route('/audio', ['GET'], async (request) => {
    const url = new URL(request.url)
    const id = url.searchParams.get('id') || ''
    const item = await store.loadItem(id)
    const folder = resolve(item.folder)
    const rel = clean(url.searchParams.get('file') || item.fullFile || '', 300)
    const target = resolve(folder, rel)
    if (target !== folder && !target.startsWith(folder + sep)) {
      throw new ApiError('INVALID_INPUT', '音频路径不合法')
    }
    if (!pathExists(target)) throw new ApiError('NOT_FOUND', '音频文件不存在', 404)
    const data = await readFile(target)
    const ext = target.toLowerCase().split('.').pop()
    const type = ext === 'mp3' ? 'audio/mpeg' : ext === 'wav' ? 'audio/wav' : 'application/octet-stream'
    const range = request.headers.get('range')
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
      if (match) {
        const total = data.length
        let start = match[1] === '' ? null : Number(match[1])
        let end = match[2] === '' ? null : Number(match[2])
        if (start == null && end == null) { /* 忽略非法范围 */ } else {
          if (start == null) {
            start = Math.max(0, total - (end || 0))
            end = total - 1
          } else if (end == null || end >= total) {
            end = total - 1
          }
          if (start >= 0 && start <= end && start < total) {
            const chunk = data.subarray(start, end + 1)
            return new Response(chunk, {
              status: 206,
              headers: {
                'content-type': type,
                'content-length': String(chunk.length),
                'content-range': `bytes ${start}-${end}/${total}`,
                'accept-ranges': 'bytes',
                'cache-control': 'no-store',
              },
            })
          }
        }
      }
    }
    return new Response(data, {
      status: 200,
      headers: {
        'content-type': type,
        'content-length': String(data.length),
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
      },
    })
  })

  route('/delete', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({}))
    if (!body?.id) throw new ApiError('INVALID_INPUT', '缺少音频 id')
    return json(await store.deleteItem(body.id))
  })

  route('/open-folder', ['POST'], async (request) => {
    const body = await request.json().catch(() => ({}))
    return json(await store.openFolder(body?.id ? String(body.id) : null))
  })

  route('/version', ['GET'], async () => json({ version: VERSION, package: PACKAGE_NAME, dialogue: true }))

  route('/engine-diag', ['GET'], async () => {
    const layout = engineLayout(config)
    const readiness = await engine.checkReadiness({ probe: false })
    return json({ layout, readiness, logPath: join(layout.root, 'engine.log') })
  })
}

async function engineCatalog(engine) {
  const capabilities = await engine.capabilities()
  const available = {
    kokoro: Boolean(capabilities?.kokoro?.ready),
    edge: Boolean(capabilities?.edge?.ready),
    say: Boolean(capabilities?.say?.ready),
  }
  // 即便 worker 暂时启动不了，也把本地模型是否已下载告诉前端
  const layout = engine.layout
  available.kokoro = available.kokoro || (pathExists(layout.modelFile) && pathExists(layout.voicesFile))
  return {
    engines: DATA.engines.map((item) => ({ ...item, available: available[item.id] !== false })),
    voices: DATA.voices,
  }
}

// ---------------------------------------------------------------------------
// Agent 工具 + Skill
// ---------------------------------------------------------------------------

const JSON_VALUE = { type: 'json' }
const asText = (label, detail) => [{ type: 'text', text: `${label}：${detail}` }]

const DIALOGUE_VOICE_POOLS = {
  kokoro: ['af_heart', 'am_michael', 'af_bella', 'am_adam', 'af_nicole', 'am_fenrir', 'am_puck', 'am_onyx'],
  edge: ['en-US-AriaNeural', 'en-US-AndrewNeural', 'en-US-JennyNeural', 'en-US-BrianNeural', 'en-US-EmmaNeural', 'en-US-GuyNeural'],
  say: ['Samantha', 'Ralph', 'Kathy', 'Fred'],
}

function parsePairSpec(raw) {
  const map = {}
  for (const chunk of String(raw || '').split(/[,;\n]+/)) {
    const piece = chunk.trim()
    if (!piece) continue
    const index = piece.search(/[=:：]/)
    if (index <= 0) continue
    const key = piece.slice(0, index).trim()
    const value = piece.slice(index + 1).trim()
    if (!key || !value) continue
    map[key] = value
    map[key.toLowerCase()] = value
    if (/^[A-Za-z]$/.test(key)) map[key.toUpperCase()] = value
  }
  return map
}

function parseDialogueScript(raw) {
  const lines = []
  const keys = []
  const text = String(raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  for (const row of text.split('\n')) {
    const trimmed = row.trim()
    if (!trimmed) continue
    const match = /^([A-Za-z0-9_\u4e00-\u9fa5]{1,20})\s*[:：]\s*(.+)$/.exec(trimmed)
    if (!match) {
      throw new ApiError('INVALID_INPUT', `台词格式不正确：${trimmed.slice(0, 40)}（每行写成 A: ... 或 Alex: ...）`)
    }
    const rawKey = match[1]
    const key = /^[A-Za-z]$/.test(rawKey) ? rawKey.toUpperCase() : rawKey
    if (!keys.includes(key)) keys.push(key)
    lines.push({ speaker: key, text: match[2].trim() })
  }
  if (!lines.length) throw new ApiError('INVALID_INPUT', '对话台词为空')
  if (keys.length < 2) throw new ApiError('INVALID_INPUT', '多人对话至少需要 2 个不同角色')
  return { lines, keys }
}

function registerTools(ctx, { store, engine, jobs, config }) {
  ctx.tools.register(defineTool({
    name: 'english_voice_guide',
    description: 'Read the English Voice Workbench workflow: how to turn English text into learning audio, which engines/voices are available, and where files are saved.',
    parameters: {},
    output: { schema: JSON_VALUE, render: (_args, value) => asText('英语口语工坊', `${value.ready ? '引擎就绪' : '引擎未就绪'} · ${value.voiceCount} 个音色 · 资料目录 ${value.libraryRoot}`) },
    execute: async () => {
      const readiness = await engine.checkReadiness({ probe: true })
      return {
        purpose: '把一段英文变成流利的美式英语口语音频，供逐句跟读、精听和模仿。',
        steps: [
          '1. 用户给一段英文（或让你写/改一段），确认目标：日常口语、面试、朗读练习等。',
          '2. 单人朗读：调用 english_voice_generate 生成音频；可指定 engine / voice / speed（0.6–1.4，默认 0.95）。',
          '3. 多人对话：调用 english_voice_dialogue，script 每行 "A: ..." 或 "Alex: ..."；用 speakers 参数指定每人音色，例如 "A=af_heart, B=am_michael"。',
          '4. 用 english_voice_status 轮询 jobId，完成后把音频文件夹、时长、逐句/逐人列表告诉用户。',
          '5. 用户想换音色、调速度或改文本，直接重新生成；english_voice_list 可以看历史。',
        ],
        engines: DATA.engines,
        voiceCount: DATA.voices.length,
        ready: readiness.ready,
        reason: readiness.reason || null,
        libraryRoot: await store.currentLibrary(),
        modelsDir: readiness.modelsDir,
        notice: readiness.ready ? null : '本地引擎未就绪：可先用 Edge 免费语音（engine=edge），或在插件目录运行 scripts/setup_engine.sh 下载 Kokoro 模型。',
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'english_voice_generate',
    description: 'Generate fluent American-English learning audio from text. Returns a jobId; poll with english_voice_status. Supports local Kokoro (default), free Edge neural voices, and macOS say.',
    parameters: {
      text: { type: 'string', required: true, description: '要朗读的英文文本（最多 6000 字符）' },
      engine: { type: 'string', enum: ['auto', 'kokoro', 'edge', 'say'], description: '语音引擎；默认 auto（优先本地 Kokoro）' },
      voice: { type: 'string', description: '音色 id，例如 af_heart / am_michael / en-US-AriaNeural；省略用默认' },
      speed: { type: 'number', description: '语速 0.6–1.4，默认 0.95' },
      title: { type: 'string', description: '可选的标题（用作文件夹名与列表标题）' },
    },
    output: { schema: JSON_VALUE, render: (_args, value) => asText('语音任务', value.jobId) },
    execute: async (args) => startSynthesis({ store, engine, jobs, input: args }),
  }))


  ctx.tools.register(defineTool({
    name: 'english_voice_dialogue',
    description: 'Generate a multi-speaker American-English dialogue audio, with a different voice for each person. Script lines use "A: ..." / "Alex: ..."; returns a jobId to poll with english_voice_status.',
    parameters: {
      script: { type: 'string', required: true, description: '对话台词，每行一个说话人，例如 "A: Hello!\nB: Hi, how are you?"（最多 60 行）' },
      speakers: { type: 'string', description: '可选，角色音色，例如 "A=af_heart, B=am_michael"；省略时按引擎自动分配不同音色' },
      names: { type: 'string', description: '可选，角色显示名，例如 "A=Alex, B=Ben"' },
      engine: { type: 'string', enum: ['auto', 'kokoro', 'edge', 'say'], description: '语音引擎；默认 kokoro（本地）' },
      speed: { type: 'number', description: '语速 0.6–1.4，默认 0.95' },
      title: { type: 'string', description: '可选的对话标题（用作文件夹名与列表标题）' },
    },
    output: { schema: JSON_VALUE, render: (_args, value) => asText('对话任务', value.jobId) },
    execute: async (args) => {
      const parsed = parseDialogueScript(args.script)
      const engineId = args.engine && ENGINES.has(args.engine) ? args.engine : 'kokoro'
      const pool = DIALOGUE_VOICE_POOLS[engineId] || DIALOGUE_VOICE_POOLS.kokoro
      if (parsed.keys.length > pool.length) {
        throw new ApiError('INVALID_INPUT', `${engineId} 引擎最多支持 ${pool.length} 个不同角色，请减少角色或换引擎`)
      }
      const voiceSpec = parsePairSpec(args.speakers)
      const nameSpec = parsePairSpec(args.names)
      const used = new Set()
      const speakers = parsed.keys.map((key, index) => {
        let voice = voiceSpec[key] || voiceSpec[key.toLowerCase()] || pool[index]
        const known = VOICES.get(voice)
        if (!known || known.engine !== engineId) voice = pool[index]
        if (used.has(voice)) {
          const next = pool.find((candidate) => !used.has(candidate))
          if (!next) throw new ApiError('INVALID_INPUT', '可用的不同音色不够，请减少角色数')
          voice = next
        }
        used.add(voice)
        return { key, name: nameSpec[key] || nameSpec[key.toLowerCase()] || key, voice }
      })
      const lines = parsed.lines.map((line) => ({ speaker: line.speaker, text: line.text }))
      return startDialogue({
        store,
        engine,
        jobs,
        input: { speakers, lines, engine: engineId, speed: args.speed, title: args.title },
      })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'english_voice_status',
    description: 'Read the progress/result of a job started by english_voice_generate.',
    parameters: { jobId: { type: 'string', required: true, description: '任务 id' } },
    output: { schema: JSON_VALUE, render: (_args, value) => asText('语音合成', `${value.status} ${Math.round((value.progress || 0) * 100)}%`) },
    execute: async (args) => {
      const job = jobs.get(args.jobId)
      if (!job) throw new ApiError('NOT_FOUND', '任务不存在或已过期', 404)
      return jobs.view(job)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'english_voice_list',
    description: 'List generated English learning audio in the workbench library, newest first.',
    parameters: {},
    output: { schema: JSON_VALUE, render: (_args, value) => asText('口语音频库', `${value.items.length} 条`) },
    execute: async () => ({ items: await store.listItems(), libraryRoot: await store.currentLibrary() }),
  }))

  ctx.tools.register(defineTool({
    name: 'english_voice_voices',
    description: 'List available TTS engines and American-English voices with readiness status.',
    parameters: {},
    output: { schema: JSON_VALUE, render: (_args, value) => asText('音色列表', `${value.voices.length} 个`) },
    execute: async () => {
      const catalog = await engineCatalog(engine)
      const readiness = await engine.checkReadiness({ probe: false })
      return { ...catalog, ready: readiness.ready, reason: readiness.reason || null }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'english_voice_set_library',
    description: 'Set the folder where generated English learning audio is saved. Only accept an existing absolute directory explicitly provided by the user; never invent a path.',
    parameters: { libraryRoot: { type: 'string', required: true, description: '已存在的绝对路径文件夹' } },
    output: { schema: JSON_VALUE, render: (_args, value) => asText('资料目录', value.libraryRoot) },
    execute: async (args) => ({ libraryRoot: await store.setLibrary(args.libraryRoot, { mustExist: true }) }),
  }))

  ctx.tools.register(defineTool({
    name: 'english_voice_get',
    description: 'Read one generated audio item, including its full text and per-sentence/per-line timing and phonemes; dialogue items also include speakers.',
    parameters: { id: { type: 'string', required: true, description: '音频 id（文件夹名）' } },
    output: { schema: JSON_VALUE, render: (_args, value) => asText('音频', `${value.title} · ${value.durationSec}s`) },
    execute: async (args) => {
      const item = await store.loadItem(args.id)
      return item
    },
  }))
}

const SKILL = {
  name: 'english-voice-workbench',
  description: '使用英语口语工坊：把英文文本生成美式英语学习音频（本地 Kokoro / Edge 免费语音 / 系统语音），可逐句跟读。用户说“生成英语音频/朗读/美音跟读/口语练习”时使用。',
  source: 'runtime',
  invocation: { modelInvocable: true, userInvocable: true },
  content: `# 英语口语工坊

把一段英文变成流利的美式英语口语音频，保存在用户选择的本地文件夹，按“连续版 + 逐句版”输出，适合跟读和精听。

## 何时用工具
- 用户给出英文文本，想要“读出来 / 生成音频 / 美音 / 跟读 / 口语练习”：调用 \`english_voice_generate\`。
- 用户想要“两个或多个人对话、情景对话、角色对话、多人朗读”：调用 \`english_voice_dialogue\`，script 每行 "A: ..." 或 "Alex: ..."。
- 多人对话时每个角色必须用不同音色；可用 \`speakers\` 指定（如 "A=af_heart, B=am_michael"），省略则自动分配。
- 用户没给文本、只给中文意思：先写一段自然、口语化、适合朗读的英文（2–6 句），再生成；对话通常写 4–10 轮。
- 查看进度：\`english_voice_status\`（jobId 由生成接口返回，通常 5 秒到 2 分钟）。
- 历史音频：\`english_voice_list\`；单条详情（含逐句文本/音标/时长）：\`english_voice_get\`。
- 音色/引擎：\`english_voice_voices\`；资料目录：\`english_voice_set_library\`（只接受用户给出的已存在目录）。
- 首次使用或不确定步骤：\`english_voice_guide\`。

## 引擎选择
- \`kokoro\`（默认）：本地 Kokoro-82M，离线、音质最自然，速度约为实时的 1/2。
- \`edge\`：微软 Edge 免费神经语音，需要联网，速度快、播报感强。
- \`say\`：macOS 系统语音，本地即时，音质一般。

## 生成后的回复
- 用业务语言说清楚：保存在哪个文件夹、总时长、多少句、用的哪个音色/引擎。
- 不要把完整 JSON 贴进聊天；需要细节时先 \`english_voice_get\` 再摘要。
- 用户要“慢一点/快一点”改 \`speed\`；要“男声/女声”换 \`voice\`；要“重读一遍”重新生成即可。

## 规则
- 只朗读用户提供或确认过的文本；不要擅自把用户的中文内容翻译成英文后直接发布。
- 不生成违法、侵权、仇恨或冒充他人的内容。
- 长文本（>3000 字符）先提醒用户分段，避免一次合成过久。`,
}

export function apply(ctx, config) {
  const store = createStore(config)
  const engine = new VoiceEngine(config)
  const jobs = createJobRunner()
  registerRoutes(ctx, { store, engine, jobs, config })
  ctx.inject(['tools'], (toolsCtx) => {
    registerTools(toolsCtx, { store, engine, jobs, config })
  })
  ctx.inject(['skills'], (skillsCtx) => {
    skillsCtx.effect(() => skillsCtx.skills.register(SKILL), 'english-voice-workbench: skill')
  })
  ctx.effect(() => () => engine.dispose(), 'english-voice-workbench: engine')
}
