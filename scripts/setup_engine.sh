#!/usr/bin/env bash
# 英语口语工坊 · 本地 Kokoro 语音环境安装脚本
#
# 用法：
#   ./scripts/setup_engine.sh [数据目录] [--python /path/to/python3.11] [--fp32]
#
# 数据目录默认是 DSH 的插件数据目录：
#   ~/Library/Application Support/dsh-desktop/harness/english-voice
#
# 脚本会：
#   1. 在 <数据目录>/engine/.venv 创建独立 Python 环境（不污染系统 Python）
#   2. 安装 kokoro-onnx / edge-tts / soundfile / mutagen（清华镜像，失败自动切官方 PyPI）
#   3. 从 HuggingFace 镜像下载 Kokoro-82M ONNX 模型与 11 个美式音色
#   4. 生成 voices-v1.0.bin，并做一次自检
#
# 依赖：curl、python3.10+（本机 miniconda 的 3.11 也行）。模型总计约 100–430 MB。
set -euo pipefail

ROOT="${HOME}/Library/Application Support/dsh-desktop/harness/english-voice"
PYTHON=""
WANT_FP32="0"
POSITIONAL=()
while [ "$#" -gt 0 ]; do
  case "$1" in
    --fp32) WANT_FP32="1"; shift ;;
    --python) PYTHON="${2:-}"; shift 2 ;;
    --python=*) PYTHON="${1#--python=}"; shift ;;
    -*) echo "未知参数：$1" >&2; exit 2 ;;
    *) POSITIONAL+=("$1"); shift ;;
  esac
done
if [ "${#POSITIONAL[@]}" -ge 1 ]; then ROOT="${POSITIONAL[0]}"; fi
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PLUGIN_ROOT="$(dirname "${SCRIPT_DIR}")"

ENGINE_DIR="${ROOT}/engine"
MODELS_DIR="${ENGINE_DIR}/models"
VOICES_DIR="${MODELS_DIR}/voice_raw"
VENV="${ENGINE_DIR}/.venv"
HF_MIRROR="${HF_MIRROR:-https://hf-mirror.com}"
HF_REPO="onnx-community/Kokoro-82M-v1.0-ONNX"
VOICE_LIST="af_heart af_bella af_nicole af_sarah af_sky af_aoede am_michael am_adam am_fenrir am_puck am_onyx"

echo "== 英语口语工坊 · 本地语音环境 =="
echo "数据目录：${ROOT}"

if [ -z "${PYTHON}" ]; then
  for candidate in python3.12 python3.11 python3.10 python3; do
    if command -v "$candidate" >/dev/null 2>&1; then
      version="$("$candidate" -c 'import sys; print(sys.version_info[0]*100+sys.version_info[1])' 2>/dev/null || echo 0)"
      if [ "${version}" -ge 310 ] && [ "${version}" -lt 314 ]; then PYTHON="$candidate"; break; fi
    fi
  done
fi
if [ -z "${PYTHON}" ] || ! command -v "$PYTHON" >/dev/null 2>&1; then
  cat >&2 <<'EOF'
没有找到 Python 3.10–3.13。可以：
  1) 安装 Homebrew 后执行：brew install python@3.12
  2) 或使用已有的 miniconda 环境，例如：
     ./scripts/setup_engine.sh --python "$HOME/Documents/deepseek-harness/default-workspace/wx-bridge/.runtime/miniconda/envs/tts/bin/python3.11"
EOF
  exit 1
fi
echo "Python：$("$PYTHON" -V 2>&1)"
if [ "${WANT_FP32}" = "0" ] && [ "$(uname -m)" = "x86_64" ]; then
  echo "检测到 Intel Mac：同时下载 fp32 模型（CPU 上实测比 int8 快约 3 倍）"
  WANT_FP32="1"
fi

mkdir -p "${ENGINE_DIR}" "${MODELS_DIR}" "${VOICES_DIR}"
if [ ! -x "${VENV}/bin/python" ]; then
  echo "== 创建虚拟环境 =="
  "$PYTHON" -m venv "${VENV}"
fi
PY="${VENV}/bin/python"

echo "== 安装 Python 依赖 =="
if ! "${PY}" -m pip install -q -i https://pypi.tuna.tsinghua.edu.cn/simple --timeout 60 \
  kokoro-onnx soundfile edge-tts mutagen; then
  echo "清华镜像失败，改用官方 PyPI…" >&2
  "${PY}" -m pip install -q --timeout 60 kokoro-onnx soundfile edge-tts mutagen
fi

download() {
  local url="$1" out="$2"
  echo "   ↓ $(basename "$out")"
  curl -fL --retry 5 --retry-delay 2 -m 1800 -o "$out" "$url"
}

echo "== 下载 Kokoro 模型（约 92 MB） =="
MODEL="${MODELS_DIR}/kokoro-v1.0.quant.onnx"
if [ ! -s "${MODEL}" ]; then
  download "${HF_MIRROR}/${HF_REPO}/resolve/main/onnx/model_quantized.onnx" "${MODEL}"
fi
if [ "${WANT_FP32}" = "1" ]; then
  FP32="${MODELS_DIR}/kokoro-v1.0.fp32.onnx"
  if [ ! -s "${FP32}" ]; then
    echo "== 下载 fp32 模型（约 326 MB，x86 CPU 上通常更快） =="
    download "${HF_MIRROR}/${HF_REPO}/resolve/main/onnx/model.onnx" "${FP32}"
  fi
fi

echo "== 下载美式音色（11 个） =="
for voice in ${VOICE_LIST}; do
  target="${VOICES_DIR}/${voice}.bin"
  if [ ! -s "${target}" ]; then
    download "${HF_MIRROR}/${HF_REPO}/resolve/main/voices/${voice}.bin" "${target}"
  fi
done

echo "== 生成 voices-v1.0.bin =="
"${PY}" - "${VOICES_DIR}" "${MODELS_DIR}/voices-v1.0.bin" ${VOICE_LIST} <<'PYEOF'
import sys, os
import numpy as np
voices_dir, out_path, *names = sys.argv[1:]
arrays = {}
for name in names:
    raw = np.fromfile(os.path.join(voices_dir, name + '.bin'), dtype=np.float32)
    if raw.size != 510 * 256:
        raise SystemExit(f'{name}: 期望 510x256，实际 {raw.size}')
    arrays[name] = raw.reshape(510, 1, 256)
with open(out_path, 'wb') as handle:
    np.savez(handle, **arrays)
print(f'  voices-v1.0.bin：{len(arrays)} 个音色，{os.path.getsize(out_path) / 1e6:.1f} MB')
PYEOF

echo "== 自检 =="
if printf '%s\n' '{"id":"setup","type":"ping"}' | "${PY}" "${PLUGIN_ROOT}/lib/engine_worker.py" --models-dir "${MODELS_DIR}" 2>/dev/null | tail -1 | grep -q '"pong"'; then
  echo "  ✓ 本地语音服务可以启动"
else
  echo "  ! 自检没有拿到 pong；请检查 ${ENGINE_DIR} 下的模型文件与 Python 依赖" >&2
fi

echo
echo "完成。回到 DSH 的「英语口语工坊」刷新即可使用本地 Kokoro。"
echo "模型目录：${MODELS_DIR}"
