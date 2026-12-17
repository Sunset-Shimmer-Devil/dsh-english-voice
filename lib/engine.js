/*
 * English Voice Workbench · 语音引擎管理
 *
 * 负责：
 *  - 找到本地 Python / Kokoro 模型 / ffmpeg
 *  - 常驻一个 Python worker 子进程（JSON-lines 协议，模型只加载一次）
 *  - 把 worker 产出的 wav 转成 mp3，并给前端提供能力状态
 */
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { delimiter, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'

const WORKER_SCRIPT = fileURLToPath(new URL('./engine_worker.py', import.meta.url))
const ENGINE_TIMEOUT_MS = 30 * 60 * 1000

export function pathExists(path) {
  if (!path) return false
  try {
    return existsSync(path)
  } catch {
    return false
  }
}

export function firstExisting(candidates) {
  for (const candidate of candidates) {
    if (candidate && pathExists(candidate)) return candidate
  }
  return null
}

export function resolvePython(config, engineDir) {
  const explicit = config?.python ? resolve(config.python) : null
  if (explicit && pathExists(explicit)) return explicit
  const venv = join(engineDir, '.venv', 'bin', 'python')
  if (pathExists(venv)) return venv
  const venvWindows = join(engineDir, '.venv', 'Scripts', 'python.exe')
  if (pathExists(venvWindows)) return venvWindows
  for (const dir of String(process.env.PATH || '').split(delimiter)) {
    if (!dir) continue
    for (const name of ['python3', 'python']) {
      const candidate = join(dir, name)
      if (pathExists(candidate)) return candidate
    }
  }
  return null
}

export function resolveFfmpeg(config) {
  if (config?.ffmpeg && pathExists(config.ffmpeg)) return resolve(config.ffmpeg)
  for (const dir of String(process.env.PATH || '').split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, 'ffmpeg')
    if (pathExists(candidate)) return candidate
  }
  return null
}

export function engineLayout(config) {
  const root = resolve(config.root)
  const engineDir = resolve(config.engineDir || join(root, 'engine'))
  const modelsDir = resolve(config.modelsDir || join(engineDir, 'models'))
  return {
    root,
    engineDir,
    modelsDir,
    modelFile: join(modelsDir, 'kokoro-v1.0.quant.onnx'),
    modelFp32File: join(modelsDir, 'kokoro-v1.0.fp32.onnx'),
    voicesFile: join(modelsDir, 'voices-v1.0.bin'),
    python: resolvePython(config, engineDir),
    ffmpeg: resolveFfmpeg(config),
  }
}

function runFfmpeg(ffmpeg, args, timeoutMs = 120000) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(ffmpeg, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk)
      if (stderr.length > 8000) stderr = stderr.slice(-8000)
    })
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      rejectPromise(new Error('ffmpeg 转码超时'))
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      rejectPromise(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolvePromise()
      else rejectPromise(new Error(`ffmpeg 转码失败（code ${code}）：${stderr.trim().slice(-400)}`))
    })
  })
}

export class VoiceEngine {
  constructor(config, options = {}) {
    this.config = config
    this.layout = engineLayout(config)
    this.logPath = join(this.layout.root, 'engine.log')
    this.worker = null
    this.readyInfo = null
    this.starting = null
    this.pending = new Map()
    this.onLog = options.onLog || (() => {})
  }

  state() {
    const layout = this.layout
    const kokoroReady = (pathExists(layout.modelFile) || pathExists(layout.modelFp32File)) && pathExists(layout.voicesFile)
    return {
      python: layout.python,
      ffmpeg: layout.ffmpeg,
      engineDir: layout.engineDir,
      modelsDir: layout.modelsDir,
      modelFile: pathExists(layout.modelFile) ? layout.modelFile : null,
      modelFp32: pathExists(layout.modelFp32File) ? layout.modelFp32File : null,
      voicesFile: pathExists(layout.voicesFile) ? layout.voicesFile : null,
      kokoroReady,
      worker: Boolean(this.worker),
      capabilities: this.readyInfo,
      workerScript: WORKER_SCRIPT,
    }
  }

  async ensureWorker() {
    if (this.worker && this.readyInfo) return this.readyInfo
    if (this.starting) return this.starting
    const layout = this.layout
    if (!layout.python) throw new Error('没有找到 Python 解释器：请先运行 scripts/setup_engine.sh 创建本地语音环境')
    if (!pathExists(WORKER_SCRIPT)) throw new Error('语音 worker 脚本缺失，请重新安装插件')

    this.starting = new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(layout.python, [WORKER_SCRIPT, '--models-dir', layout.modelsDir], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          EVW_USE_FP32: process.env.EVW_USE_FP32 || '1',
          PYTHONUNBUFFERED: '1',
        },
      })
      this.worker = child
      this.readyInfo = null

      const failStart = (error) => {
        this.starting = null
        try { child.kill('SIGKILL') } catch { /* ignore */ }
        rejectPromise(error)
      }

      const timer = setTimeout(() => {
        failStart(new Error('本地语音服务启动超时（30 秒）'))
      }, 30000)

      child.on('error', (error) => {
        clearTimeout(timer)
        failStart(new Error(`无法启动本地语音服务：${error.message}`))
      })

      const rl = createInterface({ input: child.stdout })
      let sawReady = false
      rl.on('line', (line) => {
        const trimmed = line.trim()
        if (!trimmed) return
        let message
        try {
          message = JSON.parse(trimmed)
        } catch {
          return
        }
        if (message.type === 'ready') {
          sawReady = true
          clearTimeout(timer)
          this.readyInfo = message.capabilities || {}
          this.starting = null
          resolvePromise(this.readyInfo)
          return
        }
        this.dispatch(message)
      })

      const logStream = (() => {
        try {
          mkdirSync(layout.root, { recursive: true })
          return createWriteStream(this.logPath, { flags: 'a' })
        } catch { return null }
      })()
      child.stderr.on('data', (chunk) => {
        const text = String(chunk)
        this.onLog(text.trim())
        try { logStream?.write(text) } catch { /* ignore */ }
      })

      child.on('exit', (code, signal) => {
        clearTimeout(timer)
        if (!sawReady) {
          failStart(new Error(`本地语音服务启动失败（code ${code ?? 'null'}）`))
          return
        }
        this.worker = null
        this.readyInfo = null
        this.starting = null
        const error = new Error(`本地语音服务已退出（${signal || code || 'unknown'}）`)
        for (const [, item] of this.pending) {
          if (item.reject) item.reject(error)
        }
        this.pending.clear()
      })
    })
    return this.starting
  }

  dispatch(message) {
    const id = message.id || ''
    const item = this.pending.get(id)
    if (!item) return
    if (message.type === 'progress') {
      if (item.onProgress) item.onProgress(Number(message.progress) || 0, message.stage || '')
      return
    }
    if (message.type === 'done') {
      this.pending.delete(id)
      settle(item)
      item.resolve(message.meta)
      return
    }
    if (message.type === 'pong' || message.type === 'capabilities') {
      this.pending.delete(id)
      settle(item)
      item.resolve(message.capabilities || {})
      return
    }
    if (message.type === 'error') {
      this.pending.delete(id)
      settle(item)
      item.reject(Object.assign(new Error(message.error || '语音合成失败'), { code: message.code }))
    }
  }

  async checkReadiness({ probe = true } = {}) {
    const state = this.state()
    if (!state.kokoroReady) {
      return {
        ...state,
        ready: Boolean(state.capabilities),
        reason: '本地 Kokoro 模型尚未就绪，可先使用在线免费语音',
      }
    }
    if (!probe) {
      return { ...state, ready: Boolean(state.capabilities), reason: null }
    }
    try {
      const capabilities = await this.ensureWorker()
      return { ...this.state(), capabilities, ready: true, reason: null }
    } catch (error) {
      return {
        ...this.state(),
        ready: false,
        reason: error instanceof Error ? error.message : String(error),
      }
    }
  }

  async capabilities() {
    if (this.readyInfo) return this.readyInfo
    try {
      return await this.ensureWorker()
    } catch {
      return null
    }
  }

  async request(payload, { onProgress } = {}) {
    await this.ensureWorker()
    const id = randomUUID()
    return new Promise((resolvePromise, rejectPromise) => {
      const item = { resolve: resolvePromise, reject: rejectPromise, onProgress }
      const timer = setTimeout(() => {
        this.pending.delete(id)
        try { this.worker?.kill('SIGKILL') } catch { /* ignore */ }
        rejectPromise(new Error('语音合成超时，请缩短文本后重试'))
      }, ENGINE_TIMEOUT_MS)
      item.settleTimer = () => clearTimeout(timer)
      this.pending.set(id, item)
      try {
        this.worker.stdin.write(`${JSON.stringify({ id, ...payload })}\n`)
      } catch (error) {
        this.pending.delete(id)
        clearTimeout(timer)
        rejectPromise(error)
      }
    })
  }

  async synthesize({ text, engine, voice, speed, outDir, onProgress, signal }) {
    await mkdir(outDir, { recursive: true })
    if (signal?.aborted) throw new Error('已取消')
    const abortHandler = () => {
      try { this.worker?.kill('SIGKILL') } catch { /* ignore */ }
    }
    signal?.addEventListener('abort', abortHandler, { once: true })
    try {
      const meta = await this.request(
        { type: 'synth', text, engine, voice, speed, outDir },
        { onProgress: (progress, stage) => onProgress?.(progress, stage) },
      )
      return await this.postProcess(meta, outDir, onProgress)
    } finally {
      signal?.removeEventListener('abort', abortHandler)
    }
  }

  async synthesizeDialogue({ segments, engine, speed, outDir, onProgress, signal }) {
    await mkdir(outDir, { recursive: true })
    if (signal?.aborted) throw new Error('已取消')
    const abortHandler = () => {
      try { this.worker?.kill('SIGKILL') } catch { /* ignore */ }
    }
    signal?.addEventListener('abort', abortHandler, { once: true })
    try {
      const meta = await this.request(
        { type: 'dialogue', segments, engine, speed, outDir },
        { onProgress: (progress, stage) => onProgress?.(progress, stage) },
      )
      return await this.postProcess(meta, outDir, onProgress)
    } finally {
      signal?.removeEventListener('abort', abortHandler)
    }
  }

  async postProcess(meta, outDir, onProgress) {
    const ffmpeg = this.layout.ffmpeg
    if (!ffmpeg) {
      return meta
    }
    onProgress?.(0.97, '正在转换为 MP3…')
    const audioDir = join(outDir, 'audio')
    let entries = []
    try {
      entries = await readdir(audioDir)
    } catch {
      return meta
    }
    const wavs = entries.filter((name) => name.toLowerCase().endsWith('.wav'))
    for (const name of wavs) {
      const source = join(audioDir, name)
      const target = join(audioDir, name.replace(/\.wav$/i, '.mp3'))
      try {
        await runFfmpeg(ffmpeg, [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-i', source,
          '-codec:a', 'libmp3lame', '-q:a', '4',
          target,
        ])
        await rm(source, { force: true })
      } catch (error) {
        this.onLog?.(`wav→mp3 失败：${error instanceof Error ? error.message : String(error)}`)
        return meta
      }
    }
    const swap = (value) => (typeof value === 'string' ? value.replace(/\.wav$/i, '.mp3') : value)
    const updated = {
      ...meta,
      fullFile: swap(meta.fullFile),
    }
    if (Array.isArray(meta.sentences)) {
      updated.sentences = meta.sentences.map((item) => ({ ...item, file: swap(item.file) }))
    }
    if (Array.isArray(meta.lines)) {
      updated.lines = meta.lines.map((item) => ({ ...item, file: swap(item.file) }))
    }
    return updated
  }

  dispose() {
    try { this.worker?.stdin.write('exit\n') } catch { /* ignore */ }
    try { this.worker?.kill('SIGTERM') } catch { /* ignore */ }
    this.worker = null
    this.readyInfo = null
  }
}

function settle(item) {
  if (item.settleTimer) item.settleTimer()
}
