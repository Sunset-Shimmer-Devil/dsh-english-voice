#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
English Voice Workbench · 本地语音合成 worker。

由 Node 侧以子进程方式常驻启动，通过 stdin/stdout 逐行 JSON 通信：

  请求：{"id":"...","type":"synth","text":"...","engine":"kokoro",
         "voice":"af_heart","speed":0.95,"outDir":"/abs/dir"}
  响应：{"type":"progress","id":"...","progress":0.4,"stage":"..."}
        {"type":"done","id":"...","meta":{...}}
        {"type":"error","id":"...","code":"...","error":"..."}

支持三种引擎（按质量/可用性自动降级）：
  kokoro — Kokoro-82M ONNX，本地离线，美式英语，质量最好
  edge   — Microsoft Edge 免费神经语音，联网即可用，速度最快
  say    — macOS 内置系统语音，本地即时，音质一般

模型由 `scripts/setup_engine.sh` 下载；本文件不做任何联网安装。
"""
import argparse
import asyncio
import json
import os
import re
import shutil
import subprocess
import sys
import time
import traceback
from pathlib import Path

SAMPLE_RATE = 24000          # Kokoro 输出采样率
SENTENCE_PAUSE = 0.55        # 连续版句子之间的留白（秒），方便跟读
MAX_SENTENCE_CHARS = 320     # 单句过长时在逗号处再切
MAX_TEXT_CHARS = 6000        # 单次请求上限
DIALOGUE_PAUSE = 0.8         # 对话每一句之间的留白（秒），给学习者跟读空间
MAX_DIALOGUE_LINES = 60      # 单次对话最多台词数

ABBREVIATIONS = {
    "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc",
    "e.g", "i.e", "u.s", "u.k", "a.m", "p.m", "no", "fig", "approx",
}

EDGE_VOICES = {
    "en-US-AriaNeural": "Aria · 女声 · 自然亲切",
    "en-US-JennyNeural": "Jenny · 女声 · 清晰标准",
    "en-US-EmmaNeural": "Emma · 女声 · 年轻明亮",
    "en-US-AndrewNeural": "Andrew · 男声 · 沉稳自然",
    "en-US-BrianNeural": "Brian · 男声 · 播客感",
    "en-US-GuyNeural": "Guy · 男声 · 新闻播报",
}

KOKORO_VOICE_GENDERS = {
    "af_heart": "female",
    "af_bella": "female",
    "af_nicole": "female",
    "af_sarah": "female",
    "af_sky": "female",
    "af_aoede": "female",
    "am_michael": "male",
    "am_adam": "male",
    "am_fenrir": "male",
    "am_puck": "male",
    "am_onyx": "male",
}

SAY_VOICES = {
    "Samantha": "Samantha · 女声 · 系统默认",
    "Kathy": "Kathy · 女声 · 轻快",
    "Ralph": "Ralph · 男声 · 清楚",
    "Fred": "Fred · 男声 · 老式机械",
}

KOKORO_LANGS = {"en-us"}


def log(*args):
    print("[engine]", *args, file=sys.stderr, flush=True)


# ---------------------------------------------------------------------------
# 文本切句
# ---------------------------------------------------------------------------

def normalise_text(text):
    text = str(text or "").replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t\u00a0]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def split_sentences(text):
    """把整段英文切成适合逐句学习的句子，尽量保留缩写与小数。"""
    text = normalise_text(text)
    if not text:
        return []
    chunks = []
    for para in re.split(r"\n+", text):
        para = para.strip()
        if not para:
            continue
        # 先按句末标点切；用占位符保护常见缩写和小数点
        protected = para
        for abbr in ABBREVIATIONS:
            protected = re.sub(
                r"(?i)(?<![a-z])" + re.escape(abbr) + r"\.", abbr.replace(".", "@@") + "@@", protected
            )
        protected = re.sub(r"(?<=\d)\.(?=\d)", "@@", protected)
        parts = re.split(r"(?<=[.!?])[\"')\]]*\s+", protected)
        restored = []
        for part in parts:
            part = part.replace("@@", ".").strip()
            if part:
                restored.append(part)
        # 超长句子（常见于没有标点的输入）再按分号/逗号切开
        for part in restored:
            if len(part) <= MAX_SENTENCE_CHARS:
                chunks.append(part)
                continue
            buf = ""
            for piece in re.split(r"(?<=[;:,])\s+", part):
                if buf and len(buf) + 1 + len(piece) > MAX_SENTENCE_CHARS:
                    chunks.append(buf.strip())
                    buf = piece
                else:
                    buf = (buf + " " + piece).strip()
            if buf:
                chunks.append(buf.strip())
    # 去掉纯符号碎片
    return [c for c in chunks if re.search(r"[A-Za-z0-9]", c)]


# ---------------------------------------------------------------------------
# 引擎实现
# ---------------------------------------------------------------------------

class KokoroEngine:
    name = "kokoro"

    def __init__(self, models_dir):
        self.models_dir = Path(models_dir)
        self.model_path = self.models_dir / "kokoro-v1.0.quant.onnx"
        self.fp32_path = self.models_dir / "kokoro-v1.0.fp32.onnx"
        self.voices_path = self.models_dir / "voices-v1.0.bin"
        self.kokoro = None
        self._failed = None

    def available(self):
        return self.model_path.exists() and self.voices_path.exists()

    def load(self):
        if self.kokoro is not None:
            return self.kokoro
        if self._failed:
            raise RuntimeError(self._failed)
        if not self.available():
            raise RuntimeError("Kokoro 模型文件未就绪，请先运行 scripts/setup_engine.sh 下载模型")
        try:
            import onnxruntime as rt
            from kokoro_onnx import Kokoro

            so = rt.SessionOptions()
            so.intra_op_num_threads = max(1, min(8, (os.cpu_count() or 4)))
            so.inter_op_num_threads = 1
            so.graph_optimization_level = rt.GraphOptimizationLevel.ORT_ENABLE_ALL
            model_path = str(self.model_path)
            # 有 fp32 模型时优先用它（x86 CPU 上通常比动态量化更快）
            if self.fp32_path.exists() and os.environ.get("EVW_USE_FP32", "1") == "1":
                model_path = str(self.fp32_path)
            session = rt.InferenceSession(
                model_path, sess_options=so, providers=["CPUExecutionProvider"]
            )
            self.kokoro = Kokoro.from_session(session, str(self.voices_path))
            log("Kokoro loaded:", model_path)
            return self.kokoro
        except Exception as error:  # noqa: BLE001 - 需要把原因回传给前端
            self._failed = f"{error}"
            log("Kokoro load failed:", traceback.format_exc())
            raise

    def synthesize(self, sentence, voice, speed, out_path):
        k = self.load()
        audio, sr = k.create(
            sentence,
            voice=voice,
            speed=float(speed),
            lang="en-us",
            trim=True,
            sentence_pause=0.2,
            clause_pause=0.08,
        )
        try:
            import soundfile as sf

            sf.write(str(out_path), audio, sr)
        except Exception:
            import wave
            import numpy as np

            with wave.open(str(out_path), "wb") as wav:
                wav.setnchannels(1)
                wav.setsampwidth(2)
                wav.setframerate(sr)
                wav.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
        return sr, len(audio) / float(sr)

    def phonemes(self, sentence):
        try:
            return self.load().tokenizer.phonemize(sentence, "en-us")
        except Exception:
            return ""


class SayEngine:
    name = "say"

    def __init__(self):
        self.bin = shutil.which("say")

    def available(self):
        return bool(self.bin)

    def synthesize(self, sentence, voice, speed, out_path):
        if not self.bin:
            raise RuntimeError("当前系统没有 say 命令")
        wpm = max(90, min(300, int(round(168 * float(speed)))))
        cmd = [
            self.bin, "-v", voice, "-r", str(wpm),
            "-o", str(out_path), "--data-format=LEI16@22050", sentence,
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
        if proc.returncode != 0:
            raise RuntimeError((proc.stderr or "say 合成失败").strip()[:300])
        try:
            import soundfile as sf

            info = sf.info(str(out_path))
            return info.samplerate, info.frames / float(info.samplerate)
        except Exception:
            return 22050, 0.0

    def phonemes(self, sentence):
        return ""


class EdgeEngine:
    name = "edge"

    def __init__(self):
        self._ready = None

    def available(self):
        if self._ready is None:
            try:
                import edge_tts  # noqa: F401

                self._ready = True
            except Exception:
                self._ready = False
        return self._ready

    def synthesize(self, sentence, voice, speed, out_path):
        import edge_tts

        rate = int(round((float(speed) - 1.0) * 100))
        rate_str = f"{rate:+d}%"

        async def run():
            communicate = edge_tts.Communicate(sentence, voice, rate=rate_str)
            await communicate.save(str(out_path))

        asyncio.run(run())
        try:
            from mutagen.mp3 import MP3

            return 24000, float(MP3(str(out_path)).info.length)
        except Exception:
            return 24000, 0.0

    def phonemes(self, sentence):
        return ""


# ---------------------------------------------------------------------------
# 音频拼接
# ---------------------------------------------------------------------------

def read_wav(path):
    import soundfile as sf

    data, sr = sf.read(str(path), dtype="float32", always_2d=False)
    if getattr(data, "ndim", 1) > 1:
        data = data.mean(axis=1)
    return data, sr


def write_wav(path, samples, sr):
    import soundfile as sf

    sf.write(str(path), samples, sr)


def concat_audio(parts, sr, pause, out_path):
    """parts: [(samples, sr), ...]，统一采样率后加留白拼接。"""
    import numpy as np

    pieces = []
    for index, (samples, sample_rate) in enumerate(parts):
        if sample_rate != sr:
            # 简单线性重采样，足够用于拼接（Kokoro 24k / say 22.05k）
            target_len = int(round(len(samples) * sr / float(sample_rate)))
            if target_len > 0:
                pos = np.linspace(0, len(samples) - 1, target_len)
                samples = np.interp(pos, np.arange(len(samples)), samples).astype(np.float32)
        pieces.append(samples)
        if index < len(parts) - 1 and pause > 0:
            pieces.append(np.zeros(int(sr * pause), dtype=np.float32))
    if not pieces:
        pieces = [np.zeros(int(sr * 0.2), dtype=np.float32)]
    merged = np.concatenate(pieces)
    write_wav(out_path, merged, sr)
    return len(merged) / float(sr)


# ---------------------------------------------------------------------------
# 请求处理
# ---------------------------------------------------------------------------

class Worker:
    def __init__(self, models_dir):
        self.models_dir = models_dir
        self.engines = {
            "kokoro": KokoroEngine(models_dir),
            "edge": EdgeEngine(),
            "say": SayEngine(),
        }
        self.kokoro = self.engines["kokoro"]

    def capabilities(self):
        kokoro_available = self.kokoro.available()
        caps = {
            "kokoro": {
                "ready": kokoro_available,
                "model": "Kokoro-82M ONNX (int8)" if not self.kokoro.fp32_path.exists() else "Kokoro-82M ONNX (fp32)",
                "modelsDir": str(self.models_dir),
            },
            "edge": {"ready": bool(self.engines["edge"].available())},
            "say": {"ready": bool(self.engines["say"].available())},
        }
        return caps

    def resolve_engine(self, requested):
        order = [requested, "kokoro", "edge", "say"] if requested else ["kokoro", "edge", "say"]
        for name in order:
            engine = self.engines.get(name)
            if engine and engine.available():
                return engine
        raise RuntimeError("没有可用的语音引擎：请先下载 Kokoro 模型，或检查网络后使用 Edge 语音")

    def normalise_voice(self, engine_name, voice):
        """把前端传来的音色映射到当前引擎可用的音色，避免整段失败。"""
        voice = str(voice or "").strip()
        if engine_name == "kokoro":
            return voice if voice in KOKORO_VOICE_GENDERS else "af_heart"
        if engine_name == "edge":
            return voice if voice in EDGE_VOICES else "en-US-AriaNeural"
        if engine_name == "say":
            return voice if voice in SAY_VOICES else "Samantha"
        return voice

    def voice_gender(self, engine_name, voice):
        if engine_name == "kokoro":
            return KOKORO_VOICE_GENDERS.get(voice, "")
        if engine_name == "edge":
            return "female" if any(token in voice for token in ("Aria", "Jenny", "Emma")) else "male"
        if engine_name == "say":
            return "female" if voice in ("Samantha", "Kathy") else "male"
        return ""

    def _concat_edge(self, audio_dir, items, pause):
        full_bytes = b""
        for item in items:
            with open(audio_dir / Path(item["file"]).name, "rb") as handle:
                full_bytes += handle.read()
        full_name = "full.mp3"
        with open(audio_dir / full_name, "wb") as handle:
            handle.write(full_bytes)
        total_duration = sum(item["durationSec"] for item in items) + pause * max(0, len(items) - 1)
        return f"audio/{full_name}", total_duration

    def dialogue(self, req, emit):
        """多人对话：每句话可以指定不同说话人与音色。"""
        segments = req.get("segments")
        if not isinstance(segments, list) or not segments:
            raise ValueError("对话台词为空")
        if len(segments) > MAX_DIALOGUE_LINES:
            raise ValueError(f"台词太多（{len(segments)} 句），一次最多 {MAX_DIALOGUE_LINES} 句")

        requested = (req.get("engine") or "auto").strip().lower()
        if requested == "auto":
            requested = None
        engine = self.resolve_engine(requested)
        speed = max(0.5, min(2.0, float(req.get("speed") or 0.95)))
        out_dir = Path(req.get("outDir") or "").resolve()
        if not str(out_dir):
            raise ValueError("缺少输出目录")
        audio_dir = out_dir / "audio"
        audio_dir.mkdir(parents=True, exist_ok=True)

        if engine.name == "kokoro" and engine.kokoro is None:
            emit("progress", progress=0.03, stage="正在加载本地语音模型…")
        started = time.time()
        total = len(segments)
        extension = "mp3" if engine.name == "edge" else "wav"
        parts = []
        lines = []
        speakers = {}
        for index, segment in enumerate(segments):
            if not isinstance(segment, dict):
                raise ValueError(f"第 {index + 1} 句台词格式不正确")
            text = normalise_text(segment.get("text"))
            if not text:
                raise ValueError(f"第 {index + 1} 句台词为空")
            speaker = str(segment.get("speaker") or f"S{index + 1}").strip()[:16] or "S"
            name = str(segment.get("name") or speaker).strip()[:40] or speaker
            voice = self.normalise_voice(engine.name, segment.get("voice"))
            emit(
                "progress",
                progress=0.06 + 0.88 * (index / max(1, total)),
                stage=f"正在合成第 {index + 1}/{total} 句（{name}）…",
            )
            file_path = audio_dir / f"{index + 1:03d}.{extension}"
            sample_rate, duration = engine.synthesize(text, voice, speed, file_path)
            if extension == "wav":
                samples, sr = read_wav(file_path)
                parts.append((samples, sr))
            else:
                parts.append((str(file_path), None))
            lines.append({
                "index": index,
                "speaker": speaker,
                "speakerName": name,
                "voice": voice,
                "text": text,
                "phonemes": engine.phonemes(text) if engine.name == "kokoro" else "",
                "file": f"audio/{file_path.name}",
                "durationSec": round(float(duration), 2),
            })
            if speaker not in speakers:
                speakers[speaker] = {
                    "key": speaker,
                    "name": name,
                    "voice": voice,
                    "gender": self.voice_gender(engine.name, voice),
                }

        emit("progress", progress=0.95, stage="正在拼接整段对话…")
        if engine.name == "edge":
            full_file, total_duration = self._concat_edge(audio_dir, lines, DIALOGUE_PAUSE)
        else:
            full_file = "audio/full.wav"
            total_duration = concat_audio(
                parts,
                SAMPLE_RATE if engine.name == "kokoro" else 22050,
                DIALOGUE_PAUSE,
                audio_dir / "full.wav",
            )

        cursor = 0.0
        for line in lines:
            line["startSec"] = round(cursor, 2)
            cursor += float(line["durationSec"]) + DIALOGUE_PAUSE

        script_text = "\n".join(f"{line['speaker']}: {line['text']}" for line in lines)
        meta = {
            "mode": "dialogue",
            "title": make_title(" ".join(line["text"] for line in lines)),
            "text": script_text,
            "engine": engine.name,
            "speed": speed,
            "fullFile": full_file,
            "durationSec": round(float(total_duration), 2),
            "lineCount": len(lines),
            "lines": lines,
            "speakers": list(speakers.values()),
            "elapsedMs": int((time.time() - started) * 1000),
            "createdAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        }
        emit("progress", progress=1.0, stage="完成")
        return meta

    def synth(self, req, emit):
        text = normalise_text(req.get("text"))
        if not text:
            raise ValueError("请输入要朗读的英文内容")
        if len(text) > MAX_TEXT_CHARS:
            raise ValueError(f"文本太长（{len(text)} 字符），请控制在 {MAX_TEXT_CHARS} 字符以内")
        sentences = split_sentences(text)
        if not sentences:
            raise ValueError("没有识别到可朗读的英文句子")

        requested = (req.get("engine") or "auto").strip().lower()
        if requested == "auto":
            requested = None
        engine = self.resolve_engine(requested)
        voice = self.normalise_voice(engine.name, req.get("voice"))
        speed = float(req.get("speed") or 0.95)
        speed = max(0.5, min(2.0, speed))

        out_dir = Path(req.get("outDir") or "").resolve()
        if not str(out_dir):
            raise ValueError("缺少输出目录")
        audio_dir = out_dir / "audio"
        audio_dir.mkdir(parents=True, exist_ok=True)

        started = time.time()
        total = len(sentences)
        if engine.name == "kokoro" and engine.kokoro is None:
            emit("progress", progress=0.03, stage="正在加载本地语音模型…")
        extension = "mp3" if engine.name == "edge" else "wav"
        parts = []
        items = []
        for index, sentence in enumerate(sentences):
            emit(
                "progress",
                progress=0.08 + 0.86 * (index / max(1, total)),
                stage=f"正在合成第 {index + 1}/{total} 句…",
            )
            file_path = audio_dir / f"{index + 1:03d}.{extension}"
            try:
                sample_rate, duration = engine.synthesize(sentence, voice, speed, file_path)
            except Exception as error:
                if engine.name != "kokoro":
                    raise
                # 本地模型异常时降级到其它引擎，避免整批失败
                log("Kokoro failed, fallback:", traceback.format_exc())
                fallback = self.resolve_engine("edge" if self.engines["edge"].available() else "say")
                engine = fallback
                extension = "mp3" if engine.name == "edge" else "wav"
                file_path = audio_dir / f"{index + 1:03d}.{extension}"
                voice = (
                    "en-US-AriaNeural" if engine.name == "edge" else "Samantha"
                )
                sample_rate, duration = engine.synthesize(sentence, voice, speed, file_path)
            audio_path = file_path
            if extension == "wav":
                samples, sr = read_wav(audio_path)
                parts.append((samples, sr))
            else:
                parts.append((str(audio_path), None))
            items.append({
                "index": index,
                "text": sentence,
                "phonemes": engine.phonemes(sentence) if engine.name == "kokoro" else "",
                "file": f"audio/{file_path.name}",
                "durationSec": round(float(duration), 2),
            })

        emit("progress", progress=0.95, stage="正在拼接连续版音频…")
        if engine.name == "edge":
            # Edge 输出 mp3：同参数 mp3 直接按字节拼接即可播放
            full_bytes = b""
            for item in items:
                with open(audio_dir / Path(item["file"]).name, "rb") as handle:
                    full_bytes += handle.read()
            full_name = "full.mp3"
            with open(audio_dir / full_name, "wb") as handle:
                handle.write(full_bytes)
            total_duration = sum(item["durationSec"] for item in items)
            total_duration += SENTENCE_PAUSE * max(0, len(items) - 1)
            full_file = f"audio/{full_name}"
        else:
            full_name = "full.wav"
            total_duration = concat_audio(
                parts, SAMPLE_RATE if engine.name == "kokoro" else 22050, SENTENCE_PAUSE, audio_dir / full_name
            )
            full_file = f"audio/{full_name}"

        # 句子起点时间（连续版里大致位置），前端展示时间轴用
        cursor = 0.0
        for item in items:
            item["startSec"] = round(cursor, 2)
            cursor += float(item["durationSec"]) + SENTENCE_PAUSE

        meta = {
            "mode": "single",
            "title": make_title(text),
            "text": text,
            "engine": engine.name,
            "voice": voice,
            "speed": speed,
            "fullFile": full_file,
            "durationSec": round(float(total_duration), 2),
            "sentenceCount": len(items),
            "sentences": items,
            "elapsedMs": int((time.time() - started) * 1000),
            "createdAt": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        }
        emit("progress", progress=1.0, stage="完成")
        return meta


def make_title(text):
    words = re.sub(r"\s+", " ", text).strip().split(" ")
    title = " ".join(words[:8]).strip(" ,.;:!?")
    if len(words) > 8:
        title += "…"
    return title[:80] or "Untitled"


def handle_line(worker, line, emit):
    request = json.loads(line)
    req_id = request.get("id") or ""
    kind = request.get("type") or "synth"
    if kind == "ping":
        emit("pong", id=req_id, capabilities=worker.capabilities())
        return
    if kind == "capabilities":
        emit("capabilities", id=req_id, capabilities=worker.capabilities())
        return
    if kind not in ("synth", "dialogue"):
        emit("error", id=req_id, code="BAD_REQUEST", error=f"未知请求类型 {kind}")
        return
    try:
        handler = worker.dialogue if kind == "dialogue" else worker.synth
        meta = handler(request, lambda event, **payload: emit(event, id=req_id, **payload))
        emit("done", id=req_id, meta=meta)
    except Exception as error:  # noqa: BLE001
        log("synth failed:", traceback.format_exc())
        emit("error", id=req_id, code="SYNTH_FAILED", error=str(error))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models-dir", required=True)
    args = parser.parse_args()

    worker = Worker(args.models_dir)

    def emit(event, **payload):
        message = {"type": event, **payload}
        sys.stdout.write(json.dumps(message, ensure_ascii=False) + "\n")
        sys.stdout.flush()

    emit("ready", capabilities=worker.capabilities())
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        if line in ("exit", "quit"):
            break
        try:
            handle_line(worker, line, emit)
        except Exception as error:  # noqa: BLE001
            log("bad line:", traceback.format_exc())
            emit("error", id="", code="BAD_LINE", error=str(error))


if __name__ == "__main__":
    main()
