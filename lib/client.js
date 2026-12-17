/*
 * English Voice Workbench · 客户端面板（单文件、已构建形态）
 *
 * 只依赖 react（React.createElement），不写 JSX / import；
 * 数据请求统一走 /api/dsh-english-voice。
 * 左侧栏入口注册在 sidebar.panellist，order 40（排在 Vibe 视频工作台 30 下方）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-english-voice',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback, useMemo } = React

    const API = '/api/dsh-english-voice'
    const SPEED_PRESETS = [
      { value: 0.75, label: '慢速 0.75×' },
      { value: 0.9, label: '清晰 0.9×' },
      { value: 1.0, label: '原速 1.0×' },
      { value: 1.15, label: '快速 1.15×' },
    ]

    const STYLE = `
.evw-root{container-type:inline-size;display:flex;flex-direction:column;flex:1 1 auto;width:100%;height:100%;min-height:0;min-width:0;position:relative;overflow:hidden;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);font-family:var(--dsw-font-markdown-base,system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif);font-size:13px;line-height:1.55}
.evw-root,.evw-root *,.evw-root *::before,.evw-root *::after{box-sizing:border-box}
.evw-root :focus-visible{outline:2px solid var(--dsw-alias-button-primary-fill,#3370ff);outline-offset:1px}
.evw-toolbar{position:sticky;top:0;z-index:10;flex:0 0 auto;display:flex;align-items:center;flex-wrap:wrap;gap:8px;width:100%;min-height:44px;padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e6eb);background:var(--dsw-alias-bg-layer-1,#f7f8fa)}
.evw-brand{display:flex;align-items:center;gap:8px;flex:1 1 240px;min-width:0}
.evw-brand-icon{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,#eef0f4);color:var(--dsw-alias-button-primary-fill,#3370ff);flex:0 0 auto}
.evw-brand-title{font-size:13px;font-weight:600;white-space:nowrap}
.evw-brand-sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11.5px}
.evw-toolbar-actions{display:flex;align-items:center;gap:6px;flex:0 0 auto}
.evw-btn{appearance:none;border:1px solid var(--dsw-alias-border-l2,#d0d4dc);border-radius:8px;background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:12px;line-height:1.2;padding:6px 10px;white-space:nowrap;cursor:pointer}
.evw-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,#eef0f4)}
.evw-btn:disabled{opacity:.55;cursor:not-allowed}
.evw-btn-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill,#3370ff);color:var(--dsw-alias-label-primary-foreground,#fff)}
.evw-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-fill,#3370ff);filter:brightness(1.06)}
.evw-btn-ghost{border-color:transparent;background:transparent}
.evw-btn-danger{color:var(--dsw-alias-state-error-primary,#f54a45)}
.evw-errorbar{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:7px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e6eb);background:var(--dsw-alias-bg-layer-1,#f7f8fa);color:var(--dsw-alias-state-error-primary,#f54a45);font-size:12.5px}
.evw-error-text{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.evw-body{position:relative;display:flex;flex:1 1 auto;min-height:0;min-width:0}
.evw-side{display:flex;flex-direction:column;flex:0 0 268px;width:268px;min-height:0;border-right:1px solid var(--dsw-alias-border-l1,#e5e6eb);background:var(--dsw-alias-bg-layer-1,#f7f8fa)}
.evw-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px 6px;font-size:12.5px;font-weight:600}
.evw-side-count{color:var(--dsw-alias-label-tertiary,#8a919f);font-weight:400;white-space:nowrap}
.evw-search{margin:0 12px 8px;width:auto;min-width:0;border:1px solid var(--dsw-alias-border-l2,#d0d4dc);border-radius:8px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:12px;padding:5px 8px}
.evw-side-list{display:flex;flex-direction:column;gap:4px;flex:1 1 auto;min-height:0;overflow:auto;padding:0 8px 8px}
.evw-side-empty{padding:14px 12px;color:var(--dsw-alias-label-tertiary,#8a919f);font-size:12px}
.evw-item{display:flex;flex-direction:column;gap:3px;width:100%;min-width:0;padding:7px 9px;border:1px solid transparent;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.evw-item:hover{background:var(--dsw-alias-bg-layer-2,#eef0f4)}
.evw-item-active{border-color:var(--dsw-alias-button-primary-fill,#3370ff);background:var(--dsw-alias-bg-base,#fff)}
.evw-item-title{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-weight:600}
.evw-item-meta{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11.5px}
.evw-side-foot{flex:0 0 auto;padding:8px 12px;border-top:1px solid var(--dsw-alias-border-l1,#e5e6eb);font-size:11.5px;color:var(--dsw-alias-label-tertiary,#8a919f);display:flex;flex-direction:column;gap:4px}
.evw-side-foot-row{display:flex;align-items:center;gap:6px;min-width:0}
.evw-side-foot-path{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.evw-side-narrow{display:none;gap:6px;align-items:center;padding:8px;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e6eb)}
.evw-main{display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;overflow:auto;padding:16px}
.evw-page{display:flex;flex-direction:column;gap:12px;width:100%;max-width:980px;margin:0 auto}
.evw-page-head{display:flex;flex-direction:column;gap:5px;min-width:0}
.evw-page-title{margin:0;font-size:18px;font-weight:600}
.evw-page-desc{margin:0;color:var(--dsw-alias-label-secondary,#5f6773);font-size:12.5px}
.evw-card{display:flex;flex-direction:column;gap:10px;min-width:0;padding:13px 14px;border:1px solid var(--dsw-alias-border-l1,#e5e6eb);border-radius:12px;background:var(--dsw-alias-bg-layer-1,#f7f8fa)}
.evw-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}
.evw-card-title{margin:0;font-size:13px;font-weight:600}
.evw-card-note{color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.evw-field{display:flex;flex-direction:column;gap:5px;min-width:0;font-size:12.5px}
.evw-field-label{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11.5px}
.evw-textarea{width:100%;min-width:0;min-height:132px;border:1px solid var(--dsw-alias-border-l2,#d0d4dc);border-radius:10px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:13.5px;line-height:1.7;padding:10px 11px;resize:vertical}
.evw-textarea:focus{border-color:var(--dsw-alias-button-primary-fill,#3370ff)}
.evw-chips{display:flex;flex-wrap:wrap;gap:6px;min-width:0}
.evw-chip{border:1px solid var(--dsw-alias-border-l2,#d0d4dc);border-radius:999px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#5f6773);font:inherit;font-size:12px;padding:3px 10px;cursor:pointer;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.evw-chip:hover:not(:disabled){border-color:var(--dsw-alias-button-primary-fill,#3370ff);color:var(--dsw-alias-label-primary,#1f2329)}
.evw-seg{display:inline-flex;flex-wrap:wrap;gap:4px;padding:3px;border:1px solid var(--dsw-alias-border-l1,#e5e6eb);border-radius:10px;background:var(--dsw-alias-bg-layer-2,#eef0f4)}
.evw-seg-btn{appearance:none;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#5f6773);font:inherit;font-size:12px;padding:5px 10px;cursor:pointer;display:flex;align-items:center;gap:5px}
.evw-seg-btn-active{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);box-shadow:0 1px 3px rgba(0,0,0,.12);font-weight:600}
.evw-seg-btn:disabled{opacity:.5;cursor:not-allowed}
.evw-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary,#19b36b);flex:0 0 auto}
.evw-dot-off{background:var(--dsw-alias-border-l2,#d0d4dc)}
.evw-voice-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;min-width:0}
.evw-voice{display:flex;flex-direction:column;gap:2px;min-width:0;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,#d0d4dc);border-radius:10px;background:var(--dsw-alias-bg-base,#fff);color:inherit;font:inherit;text-align:left;cursor:pointer}
.evw-voice:hover{border-color:var(--dsw-alias-button-primary-fill,#3370ff)}
.evw-voice-active{border-color:var(--dsw-alias-button-primary-fill,#3370ff);box-shadow:0 0 0 1px var(--dsw-alias-button-primary-fill,#3370ff) inset}
.evw-voice-name{display:flex;align-items:center;gap:5px;font-size:12.5px;font-weight:600;min-width:0}
.evw-voice-name span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.evw-voice-desc{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11px}
.evw-tag{display:inline-flex;align-items:center;padding:0 5px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,#eef0f4);color:var(--dsw-alias-label-tertiary,#8a919f);font-size:10.5px;font-weight:400;white-space:nowrap}
.evw-row{display:flex;align-items:center;flex-wrap:wrap;gap:10px;min-width:0}
.evw-speed{display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 240px}
.evw-range{flex:1 1 120px;min-width:90px;accent-color:var(--dsw-alias-button-primary-fill,#3370ff)}
.evw-speed-val{font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary,#5f6773);font-size:12px;white-space:nowrap}
.evw-form-foot{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding-top:2px}
.evw-generate{min-width:132px;padding:9px 18px;font-size:13px}
.evw-hint{margin:0;color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11.5px}
.evw-progress{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l1,#e5e6eb);border-radius:12px;background:var(--dsw-alias-bg-layer-1,#f7f8fa)}
.evw-progress-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13px}
.evw-progress-text{font-weight:600}
.evw-bar{position:relative;width:100%;height:6px;border-radius:999px;background:var(--dsw-alias-border-l2,#d0d4dc);overflow:hidden}
.evw-bar-fill{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:var(--dsw-alias-button-primary-fill,#3370ff);transition:width .4s ease}
.evw-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0}
.evw-pill{display:inline-flex;align-items:center;gap:4px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:2px 8px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,#eef0f4);color:var(--dsw-alias-label-secondary,#5f6773);font-size:11.5px}
.evw-player{width:100%;margin:2px 0}
.evw-player audio{width:100%;height:38px}
.evw-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.evw-sentences{display:flex;flex-direction:column;gap:8px;min-width:0}
.evw-sent{display:flex;align-items:flex-start;gap:10px;min-width:0;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1,#e5e6eb);border-radius:10px;background:var(--dsw-alias-bg-base,#fff)}
.evw-sent-active{border-color:var(--dsw-alias-button-primary-fill,#3370ff);box-shadow:0 0 0 1px var(--dsw-alias-button-primary-fill,#3370ff) inset}
.evw-sent-play{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border:1px solid var(--dsw-alias-border-l2,#d0d4dc);border-radius:50%;background:var(--dsw-alias-bg-layer-1,#f7f8fa);color:var(--dsw-alias-label-primary,#1f2329);cursor:pointer;font-size:12px;line-height:1}
.evw-sent-play:hover{border-color:var(--dsw-alias-button-primary-fill,#3370ff);color:var(--dsw-alias-button-primary-fill,#3370ff)}
.evw-sent-body{display:flex;flex-direction:column;gap:3px;flex:1 1 auto;min-width:0}
.evw-sent-text{overflow-wrap:anywhere;font-size:13px}
.evw-sent-meta{display:flex;align-items:center;flex-wrap:wrap;gap:8px;color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11px}
.evw-sent-phon{color:var(--dsw-alias-label-secondary,#5f6773);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;overflow-wrap:anywhere}
.evw-sent-loop{flex:0 0 auto;border:0;background:transparent;color:var(--dsw-alias-label-tertiary,#8a919f);font:inherit;font-size:11px;cursor:pointer;padding:4px}
.evw-sent-loop-on{color:var(--dsw-alias-button-primary-fill,#3370ff);font-weight:600}
.evw-empty{display:flex;flex-direction:column;align-items:center;gap:12px;max-width:560px;margin:auto;padding:34px 20px;text-align:center}
.evw-empty-icon{font-size:38px;line-height:1}
.evw-empty-title{margin:0;font-size:20px;font-weight:600}
.evw-empty-text{margin:0;color:var(--dsw-alias-label-secondary,#5f6773);font-size:12.5px}
.evw-empty-steps{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px;text-align:left;color:var(--dsw-alias-label-secondary,#5f6773);font-size:12.5px}
.evw-empty-steps li{padding:7px 10px;border:1px solid var(--dsw-alias-border-l1,#e5e6eb);border-radius:8px;background:var(--dsw-alias-bg-layer-1,#f7f8fa)}
.evw-center{display:flex;align-items:center;justify-content:center;gap:8px;margin:auto;padding:32px;color:var(--dsw-alias-label-tertiary,#8a919f);font-size:12.5px}
.evw-spinner{display:inline-block;width:12px;height:12px;border:2px solid var(--dsw-alias-border-l2,#d0d4dc);border-top-color:var(--dsw-alias-button-primary-fill,#3370ff);border-radius:50%;animation:evw-spin .8s linear infinite;vertical-align:-2px}
@keyframes evw-spin{to{transform:rotate(360deg)}}
.evw-mode-tabs{display:inline-flex;gap:4px;padding:3px;border:1px solid var(--dsw-alias-border-l1,#e5e6eb);border-radius:10px;background:var(--dsw-alias-bg-layer-2,#eef0f4);align-self:flex-start}
.evw-mode-tab{appearance:none;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#5f6773);font:inherit;font-size:12.5px;padding:6px 14px;cursor:pointer;white-space:nowrap}
.evw-mode-tab-active{background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.12)}
.evw-mode-tab:disabled{opacity:.55;cursor:not-allowed}
.evw-dialogue-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;min-width:0}
.evw-speaker-card{display:flex;flex-direction:column;gap:6px;min-width:0;padding:9px 10px;border:1px solid var(--dsw-alias-border-l1,#e5e6eb);border-left:3px solid #4f6ef7;border-radius:8px;background:var(--dsw-alias-bg-base,#fff)}
.evw-speaker-head{display:flex;align-items:center;gap:7px;min-width:0}
.evw-avatar{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;color:#fff;font-size:12px;font-weight:600;flex:0 0 auto}
.evw-avatar-sm{width:20px;height:20px;font-size:11px}
.evw-speaker-name{flex:1 1 auto;min-width:0;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:12.5px;font-weight:600;padding:3px 5px}
.evw-speaker-name:hover{border-color:var(--dsw-alias-border-l1,#e5e6eb)}
.evw-speaker-name:focus{border-color:var(--dsw-alias-border-l2,#d0d4dc);background:var(--dsw-alias-bg-base,#fff)}
.evw-speaker-remove{border:0;background:transparent;color:var(--dsw-alias-label-tertiary,#8a919f);font:inherit;font-size:11px;cursor:pointer;padding:3px 5px}
.evw-speaker-remove:hover{color:var(--dsw-alias-state-error-primary,#f54a45)}
.evw-speaker-select{width:100%;min-width:0;border:1px solid var(--dsw-alias-border-l2,#d0d4dc);border-radius:6px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);font:inherit;font-size:12px;padding:5px 6px}
.evw-textarea-script{min-height:170px;font-size:13px}
.evw-script-status{display:flex;align-items:flex-start;gap:5px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#5f6773);overflow-wrap:anywhere}
.evw-script-ok{color:var(--dsw-alias-state-success-primary,#1f9d63)}
.evw-script-error{color:var(--dsw-alias-state-error-primary,#f54a45)}
.evw-speaker-legend{display:flex;flex-wrap:wrap;gap:6px;min-width:0;margin-top:2px}
.evw-speaker-chip{display:inline-flex;align-items:center;gap:5px;padding:2px 8px 2px 3px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,#eef0f4);color:var(--dsw-alias-label-secondary,#5f6773);font-size:11.5px}
.evw-speaker-chip-voice{color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11px}
.evw-line{border-left:3px solid transparent}
.evw-line-head{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap}
.evw-line-name{font-size:12.5px;font-weight:600}
.evw-line-voice{color:var(--dsw-alias-label-tertiary,#8a919f);font-size:11px}
.evw-toast{position:absolute;left:50%;bottom:18px;z-index:50;transform:translateX(-50%);max-width:min(90%,480px);padding:8px 14px;border:1px solid var(--dsw-alias-border-l2,#d0d4dc);border-radius:999px;background:var(--dsw-alias-bg-layer-2,#eef0f4);color:var(--dsw-alias-label-primary,#1f2329);font-size:12.5px;box-shadow:0 6px 20px rgba(0,0,0,.14)}
.evw-notice{display:flex;align-items:flex-start;gap:8px;padding:9px 12px;border:1px solid var(--dsw-alias-border-l1,#e5e6eb);border-radius:10px;background:var(--dsw-alias-bg-layer-2,#eef0f4);color:var(--dsw-alias-label-secondary,#5f6773);font-size:12px;overflow-wrap:anywhere}
.evw-notice-warn{border-color:var(--dsw-alias-state-warning-primary,#e6a23c);color:var(--dsw-alias-state-warning-primary,#8a5a00)}
@container (max-width:960px){.evw-side{width:100%;flex:0 0 auto;max-height:32%;border-right:0;border-bottom:1px solid var(--dsw-alias-border-l1,#e5e6eb)}.evw-side-head,.evw-search,.evw-side-list,.evw-side-foot{display:none}.evw-side-narrow{display:flex}.evw-main{padding:12px}}
@container (max-width:720px){.evw-brand{flex:1 1 100%}.evw-voice-grid{grid-template-columns:minmax(0,1fr)}.evw-dialogue-grid{grid-template-columns:minmax(0,1fr)}.evw-page-title{font-size:16px}}
@media (prefers-reduced-motion:reduce){.evw-spinner{animation:none}.evw-bar-fill{transition:none}}
`

    // ---------- 工具 ----------

    async function request(path, options) {
      const config = options || {}
      const init = { method: config.method || 'GET', credentials: 'same-origin', headers: {} }
      if (config.signal) init.signal = config.signal
      if (config.body !== undefined) {
        init.headers['Content-Type'] = 'application/json'
        init.body = JSON.stringify(config.body)
      }
      let response
      try {
        response = await fetch(API + path, init)
      } catch (error) {
        if (error && error.name === 'AbortError') throw error
        throw new Error('无法连接本地服务，请确认工作台后端已加载后重试。')
      }
      let data = null
      try { data = await response.json() } catch { data = null }
      if (!response.ok) {
        const message = data && typeof data.error === 'string' && data.error ? data.error : '请求失败（HTTP ' + response.status + '）'
        const failure = new Error(message)
        failure.code = data && typeof data.code === 'string' ? data.code : 'HTTP_' + response.status
        throw failure
      }
      return data
    }

    function sleep(ms, signal) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          if (signal) signal.removeEventListener('abort', onAbort)
          resolve()
        }, ms)
        function onAbort() {
          clearTimeout(timer)
          const error = new Error('aborted')
          error.name = 'AbortError'
          reject(error)
        }
        if (signal) {
          if (signal.aborted) { onAbort(); return }
          signal.addEventListener('abort', onAbort, { once: true })
        }
      })
    }

    async function pollJob(jobId, signal, onUpdate) {
      for (;;) {
        await sleep(1300, signal)
        const data = await request('/job-status?id=' + encodeURIComponent(jobId), { signal })
        if (!data) continue
        if (onUpdate) onUpdate(data)
        if (data.status === 'done') return data
        if (data.status === 'error' || data.status === 'cancelled') {
          const failure = new Error(data.error || '合成失败，请重试')
          failure.code = data.code
          throw failure
        }
      }
    }

    function audioUrl(id, file) {
      return API + '/audio?id=' + encodeURIComponent(id) + '&file=' + encodeURIComponent(file || '')
    }

    function fmtDuration(seconds) {
      const total = Math.max(0, Math.round(Number(seconds) || 0))
      const minutes = Math.floor(total / 60)
      const rest = total % 60
      return minutes > 0 ? minutes + ':' + String(rest).padStart(2, '0') : rest + ' 秒'
    }

    function fmtDate(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      const pad = (n) => String(n).padStart(2, '0')
      return (date.getMonth() + 1) + '月' + date.getDate() + '日 ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
    }

    function engineLabel(engines, id) {
      const found = (engines || []).find((item) => item.id === id)
      return found ? found.label : id || ''
    }

    function voiceLabel(voices, id) {
      const found = (voices || []).find((item) => item.id === id)
      return found ? found.label : id || ''
    }

    // ---------- 对话辅助 ----------

    const SPEAKER_COLORS = ['#4f6ef7', '#1f9d63', '#c06a1e', '#8a5cd6', '#d6455a', '#2a9d9d']
    const FEMALE_NAMES = ['Emma', 'Chloe', 'Sophie', 'Grace', 'Ava', 'Mia']
    const MALE_NAMES = ['Alex', 'Ben', 'Daniel', 'Chris', 'Ethan', 'Noah']

    function voicePoolFor(voices, engineId) {
      const list = (voices || []).filter((voice) => voice.engine === engineId)
      return [...list.filter((voice) => voice.recommended), ...list.filter((voice) => !voice.recommended)]
    }

    function makeDefaultSpeakers(voices, engineId) {
      const pool = voicePoolFor(voices, engineId).slice(0, 2)
      return pool.map((voice, index) => ({
        key: String.fromCharCode(65 + index),
        name: voice.gender === 'female'
          ? (FEMALE_NAMES[index] || 'Emma')
          : (MALE_NAMES[index] || 'Alex'),
        voice: voice.id,
      }))
    }

    function parseDialogueScriptClient(raw) {
      const lines = []
      const keys = []
      const errors = []
      const text = String(raw || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
      for (const row of text.split('\n')) {
        const trimmed = row.trim()
        if (!trimmed) continue
        const match = /^([A-Za-z0-9_\u4e00-\u9fa5]{1,20})\s*[:：]\s*(.+)$/.exec(trimmed)
        if (!match) {
          errors.push('台词格式不正确：' + trimmed.slice(0, 24) + '（写成 A: ...）')
          continue
        }
        const rawKey = match[1]
        const key = /^[A-Za-z]$/.test(rawKey) ? rawKey.toUpperCase() : rawKey
        if (!keys.includes(key)) keys.push(key)
        lines.push({ speaker: key, text: match[2].trim() })
      }
      return { lines, keys, errors }
    }

    function lineItems(detail) {
      if (!detail) return []
      if (detail.mode === 'dialogue') return Array.isArray(detail.lines) ? detail.lines : []
      return Array.isArray(detail.sentences) ? detail.sentences : []
    }

    function speakerColor(index) {
      return SPEAKER_COLORS[index % SPEAKER_COLORS.length]
    }

    // ---------- 图标 ----------

    function IconHeadphones(props) {
      const size = (props && props.size) || 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      },
        h('path', { d: 'M4 14v-2a8 8 0 0 1 16 0v2' }),
        h('path', { d: 'M4 14h2.2v5H5a1 1 0 0 1-1-1z' }),
        h('path', { d: 'M20 14h-2.2v5H19a1 1 0 0 0 1-1z' }))
    }

    function Glyph(props) {
      const size = (props && props.size) || 18
      const active = props && props.active === true
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      },
        h('path', { d: 'M4 14v-2a8 8 0 0 1 16 0v2' }),
        h('path', { d: 'M4 14h2.4v5.2H5.2A1.2 1.2 0 0 1 4 18z', fill: active ? 'currentColor' : 'none' }),
        h('path', { d: 'M20 14h-2.4v5.2h1.2A1.2 1.2 0 0 0 20 18z', fill: active ? 'currentColor' : 'none' }))
    }

    // ---------- 主体 ----------

    function Panel(props) {
      const input = props || {}
      const workspace = input.workspace || null
      const [bootState, setBootState] = useState(null)
      const [items, setItems] = useState([])
      const [booting, setBooting] = useState(true)
      const [error, setError] = useState(null)
      const [toast, setToast] = useState(null)
      const [text, setText] = useState('')
      const [engineId, setEngineId] = useState('kokoro')
      const [voiceId, setVoiceId] = useState('af_heart')
      const [speed, setSpeed] = useState(0.95)
      const [job, setJob] = useState(null)
      const [view, setView] = useState('new') // new | detail
      const [selectedId, setSelectedId] = useState(null)
      const [detail, setDetail] = useState(null)
      const [search, setSearch] = useState('')
      const [showPhonemes, setShowPhonemes] = useState(true)
      const [playing, setPlaying] = useState(null) // { index, kind }
      const [activeSentence, setActiveSentence] = useState(-1)
      const [loopIndex, setLoopIndex] = useState(-1)
      const [busyAction, setBusyAction] = useState('')
      const [generating, setGenerating] = useState(false)
      const [mode, setMode] = useState('single') // single | dialogue
      const [dialogueScript, setDialogueScript] = useState('')
      const [speakers, setSpeakers] = useState([])
      const [serverFeatures, setServerFeatures] = useState({ version: null, dialogue: false })
      const pollRef = useRef(null)
      const audioRef = useRef(null)
      const toastTimer = useRef(null)
      const mountedRef = useRef(true)

      const showToast = useCallback((message) => {
        setToast({ message })
        if (toastTimer.current) clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(() => {
          if (mountedRef.current) setToast(null)
        }, 2600)
      }, [])

      useEffect(() => () => {
        mountedRef.current = false
        if (toastTimer.current) clearTimeout(toastTimer.current)
        if (pollRef.current) pollRef.current.abort()
        if (audioRef.current) {
          try { audioRef.current.pause() } catch { /* ignore */ }
        }
      }, [])

      const refreshItems = useCallback(async (signal) => {
        try {
          const data = await request('/library', { signal })
          if (!mountedRef.current) return
          setItems(Array.isArray(data.items) ? data.items : [])
        } catch (failure) {
          if (failure && failure.name === 'AbortError') return
          if (mountedRef.current) setError(failure.message)
        }
      }, [])

      const bootstrap = useCallback(async (signal) => {
        try {
          const data = await request('/state', { signal })
          if (!mountedRef.current) return
          setBootState(data)
          setError(null)
          let versionInfo = null
          try {
            versionInfo = await request('/version', { signal })
          } catch { versionInfo = null }
          if (mountedRef.current) {
            setServerFeatures({
              version: (versionInfo && versionInfo.version) || data.version || null,
              dialogue: Boolean((versionInfo && versionInfo.dialogue) || data.dialogue),
            })
          }
          if (data.defaults) {
            if (data.defaults.engine) setEngineId(data.defaults.engine)
            if (data.defaults.voice) setVoiceId(data.defaults.voice)
            if (typeof data.defaults.speed === 'number') setSpeed(data.defaults.speed)
          }
          const library = await request('/library', { signal })
          if (!mountedRef.current) return
          setItems(Array.isArray(library.items) ? library.items : [])
        } catch (failure) {
          if (failure && failure.name === 'AbortError') return
          if (mountedRef.current) setError(failure.message)
        } finally {
          if (mountedRef.current) setBooting(false)
        }
      }, [])

      useEffect(() => {
        const controller = new AbortController()
        bootstrap(controller.signal)
        return () => controller.abort()
      }, [bootstrap])


      const openDetail = useCallback(async (id) => {
        if (!id) return
        setSelectedId(id)
        setView('detail')
        setDetail(null)
        setActiveSentence(-1)
        setPlaying(null)
        try {
          const data = await request('/item?id=' + encodeURIComponent(id))
          if (!mountedRef.current) return
          setDetail(data)
        } catch (failure) {
          if (mountedRef.current) setError(failure.message)
        }
      }, [])

      // 面板重新激活时刷新列表
      useEffect(() => {
        if (!input.active) return
        if (booting) return
        refreshItems()
      }, [input.active, booting, refreshItems])

      const engines = (bootState && bootState.engines) || []
      const allVoices = (bootState && bootState.voices) || []
      const voices = useMemo(
        () => allVoices.filter((voice) => voice.engine === engineId),
        [allVoices, engineId],
      )

      const currentEngine = useMemo(
        () => engines.find((engine) => engine.id === engineId) || null,
        [engines, engineId],
      )

      // 首次拿到音色列表后，给多人对话准备 4 个不同音色的角色
      useEffect(() => {
        if (speakers.length || !allVoices.length) return
        const initial = makeDefaultSpeakers(allVoices, engineId)
        if (initial.length >= 2) setSpeakers(initial)
      }, [allVoices, engineId, speakers.length])

      function switchEngine(nextEngine) {
        setEngineId(nextEngine)
        const candidates = allVoices.filter((voice) => voice.engine === nextEngine)
        const recommended = candidates.find((voice) => voice.recommended) || candidates[0]
        if (recommended) setVoiceId(recommended.id)
        if (mode === 'dialogue') {
          const pool = voicePoolFor(allVoices, nextEngine)
          setSpeakers((current) => current.map((speaker, index) => ({
            ...speaker,
            voice: pool[index] ? pool[index].id : speaker.voice,
          })))
        }
      }

      function switchMode(nextMode) {
        setMode(nextMode)
        setView('new')
        setJob(null)
        setError(null)
        if (nextMode === 'dialogue' && !dialogueScript.trim()) {
          const samples = (bootState && bootState.dialogueSamples) || []
          if (samples.length) setDialogueScript(samples[0].script)
        }
      }

      function applySample(sample) {
        setText(sample.text || '')
        setView('new')
        setJob(null)
        setError(null)
      }

      async function chooseDirectory() {
        if (!workspace || typeof workspace.pickDirectory !== 'function') {
          showToast('当前宿主版本不支持选择文件夹')
          return
        }
        try {
          const picked = await workspace.pickDirectory()
          if (!picked) return
          const path = typeof picked === 'string' ? picked : picked.path || picked.directory
          if (!path) return
          await request('/config', { method: 'POST', body: { libraryRoot: path } })
          showToast('资料目录已更新')
          const data = await request('/state')
          if (mountedRef.current) setBootState(data)
          await refreshItems()
        } catch (failure) {
          showToast(failure.message || '切换目录失败')
        }
      }

      const dialogueParse = useMemo(() => parseDialogueScriptClient(dialogueScript), [dialogueScript])
      const dialogueCheck = useMemo(() => {
        if (speakers.length < 2) return { ok: false, message: '多人对话至少需要 2 个角色' }
        const voiceSet = new Set()
        for (const speaker of speakers) {
          if (!String(speaker.name || '').trim()) return { ok: false, message: '给每个角色填一个名字' }
          if (!speaker.voice) return { ok: false, message: '每个角色都要选择音色' }
          if (voiceSet.has(speaker.voice)) return { ok: false, message: '每个角色需要不同音色，请换一个' }
          voiceSet.add(speaker.voice)
        }
        if (dialogueParse.errors.length) return { ok: false, message: dialogueParse.errors[0] }
        if (!dialogueParse.lines.length) return { ok: false, message: '请输入对话台词' }
        if (dialogueParse.lines.length < 2) return { ok: false, message: '至少需要 2 句台词' }
        for (const key of dialogueParse.keys) {
          if (!speakers.some((speaker) => speaker.key === key)) {
            return { ok: false, message: '台词里的角色 ' + key + ' 还没有定义' }
          }
        }
        const total = dialogueParse.lines.reduce((sum, line) => sum + line.text.length, 0)
        if (total > 10000) return { ok: false, message: '对话太长，请控制在 10000 字符以内' }
        return { ok: true, message: '识别到 ' + dialogueParse.keys.length + ' 个角色 · ' + dialogueParse.lines.length + ' 句台词' }
      }, [dialogueParse, speakers])

      async function runJob(endpoint, body) {
        if (generating) return
        setError(null)
        setGenerating(true)
        setJob({ status: 'running', progress: 0, stage: '准备中…', elapsedMs: 0 })
        const controller = new AbortController()
        pollRef.current = controller
        try {
          const started = await request(endpoint, { method: 'POST', body })
          const finished = await pollJob(started.jobId, controller.signal, (update) => {
            if (mountedRef.current) setJob(update)
          })
          if (!mountedRef.current) return
          setJob(finished)
          showToast(((finished.result && finished.result.mode === 'dialogue') ? '对话已生成 · ' : '音频已生成 · ') + fmtDuration(finished.result && finished.result.durationSec))
          await refreshItems()
          if (finished.result && finished.result.id) {
            await openDetail(finished.result.id)
          }
          setGenerating(false)
        } catch (failure) {
          if (failure && failure.name === 'AbortError') return
          if (!mountedRef.current) return
          setError(failure.message)
          setJob(null)
          setGenerating(false)
        } finally {
          if (pollRef.current === controller) pollRef.current = null
        }
      }

      async function generateSingle() {
        const value = text.trim()
        if (!value) { showToast('先输入一段英文再生成'); return }
        if (value.length > 6000) { showToast('文本太长，请控制在 6000 字符以内'); return }
        await runJob('/synthesize', { text: value, engine: engineId, voice: voiceId, speed })
      }

      async function generateDialogue() {
        if (!serverFeatures.dialogue) { showToast('多人对话需要重启 DSH 后启用'); return }
        if (!dialogueCheck.ok) { showToast(dialogueCheck.message); return }
        await runJob('/dialogue', {
          engine: engineId,
          speed,
          speakers: speakers.map((speaker) => ({ key: speaker.key, name: String(speaker.name || '').trim(), voice: speaker.voice })),
          lines: dialogueParse.lines,
        })
      }

      function addSpeaker() {
        if (speakers.length >= 4) { showToast('界面最多 4 个角色；更多角色可以让 AI 用工具生成'); return }
        const pool = voicePoolFor(allVoices, engineId)
        const used = new Set(speakers.map((speaker) => speaker.voice))
        const nextVoice = pool.find((voice) => !used.has(voice.id))
        if (!nextVoice) { showToast('这个引擎没有更多可用音色了'); return }
        const key = String.fromCharCode(65 + speakers.length)
        setSpeakers([...speakers, {
          key,
          name: nextVoice.gender === 'female' ? (FEMALE_NAMES[speakers.length] || 'Emma') : (MALE_NAMES[speakers.length] || 'Alex'),
          voice: nextVoice.id,
        }])
      }

      function removeSpeaker(key) {
        if (speakers.length <= 2) { showToast('至少保留 2 个角色'); return }
        setSpeakers(speakers.filter((speaker) => speaker.key !== key))
      }

      function updateSpeaker(key, patch) {
        setSpeakers(speakers.map((speaker) => (speaker.key === key ? { ...speaker, ...patch } : speaker)))
      }

      function applyDialogueSample(sample) {
        setDialogueScript(sample.script || '')
        setView('new')
        setJob(null)
        setError(null)
      }

      async function cancelJob() {
        if (!job || !job.id) return
        try {
          await request('/job-cancel', { method: 'POST', body: { id: job.id } })
          if (pollRef.current) pollRef.current.abort()
          showToast('已取消')
          setGenerating(false)
          setJob(null)
        } catch (failure) {
          showToast(failure.message || '取消失败')
        }
      }

      function playAudio(kind, file, index, startSeconds) {
        const audio = audioRef.current
        if (!audio || !detail) return
        audio.src = audioUrl(detail.id, file)
        audio.currentTime = 0
        const promise = audio.play()
        if (promise && promise.catch) promise.catch(() => {})
        setPlaying({ kind, index: typeof index === 'number' ? index : -1 })
        setActiveSentence(typeof index === 'number' ? index : -1)
        if (kind === 'full' && typeof startSeconds === 'number' && startSeconds > 0) {
          try { audio.currentTime = startSeconds } catch { /* ignore */ }
        }
      }

      function toggleSentence(index) {
        const sentence = lineItems(detail)[index] || null
        if (!sentence) return
        const audio = audioRef.current
        if (audio && playing && playing.kind === 'sentence' && playing.index === index) {
          try { audio.pause() } catch { /* ignore */ }
          setPlaying(null)
          return
        }
        playAudio('sentence', sentence.file, index, sentence.startSec)
      }

      function toggleLoop(index) {
        setLoopIndex(loopIndex === index ? -1 : index)
      }

      function onTimeUpdate() {
        const audio = audioRef.current
        if (!audio || !detail || playing?.kind !== 'full') return
        const time = audio.currentTime
        const sentences = lineItems(detail)
        let index = -1
        for (let i = 0; i < sentences.length; i += 1) {
          const start = Number(sentences[i].startSec) || 0
          const end = start + (Number(sentences[i].durationSec) || 0) + 0.6
          if (time >= start && time < end) { index = i; break }
        }
        setActiveSentence(index)
      }

      function onAudioEnded() {
        const items = lineItems(detail)
        if (loopIndex >= 0 && items[loopIndex]) {
          playAudio('sentence', items[loopIndex].file, loopIndex, 0)
          return
        }
        setPlaying(null)
        setActiveSentence(-1)
      }

      async function copyText() {
        const value = (detail && detail.text) || text
        if (!value) return
        try {
          await navigator.clipboard.writeText(value)
          showToast('文本已复制')
        } catch {
          showToast('复制失败，请手动选择文本')
        }
      }

      async function openFolder(id) {
        setBusyAction('open')
        try {
          await request('/open-folder', { method: 'POST', body: id ? { id } : {} })
        } catch (failure) {
          showToast(failure.message || '打开文件夹失败')
        } finally {
          if (mountedRef.current) setBusyAction('')
        }
      }

      async function deleteItem(id) {
        if (!id) return
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          if (!window.confirm('删除这条音频？文件会从资料目录里移除。')) return
        }
        setBusyAction('delete')
        try {
          await request('/delete', { method: 'POST', body: { id } })
          showToast('已删除')
          if (selectedId === id) {
            setSelectedId(null)
            setDetail(null)
            setView('new')
          }
          await refreshItems()
        } catch (failure) {
          showToast(failure.message || '删除失败')
        } finally {
          if (mountedRef.current) setBusyAction('')
        }
      }

      function retry() {
        setError(null)
        if (!bootState) {
          setBooting(true)
          bootstrap()
        } else {
          refreshItems()
        }
      }

      const filteredItems = useMemo(() => {
        const keyword = search.trim().toLowerCase()
        if (!keyword) return items
        return items.filter((item) =>
          String(item.title || '').toLowerCase().includes(keyword) ||
          String(item.text || '').toLowerCase().includes(keyword) ||
          String(item.voice || '').toLowerCase().includes(keyword) ||
          (item.speakers || []).some((speaker) => String(speaker.name || '').toLowerCase().includes(keyword)))
      }, [items, search])

      function renderSidebar() {
        return h('aside', { className: 'evw-side' },
          h('div', { className: 'evw-side-head' },
            h('span', null, '音频库'),
            h('span', { className: 'evw-side-count' }, items.length ? items.length + ' 条' : '空')),
          h('input', {
            className: 'evw-search',
            type: 'search',
            placeholder: '搜索标题或文本…',
            value: search,
            onChange: (event) => setSearch(event.target.value),
            'aria-label': '搜索音频',
          }),
          h('div', { className: 'evw-side-list' },
            filteredItems.length
              ? filteredItems.map((item) => h('button', {
                key: item.id,
                type: 'button',
                className: 'evw-item' + (selectedId === item.id ? ' evw-item-active' : ''),
                onClick: () => openDetail(item.id),
                title: item.title,
              },
                h('span', { className: 'evw-item-title' }, (item.mode === 'dialogue' ? '🎭 ' : '') + (item.title || item.id)),
                h('span', { className: 'evw-item-meta' }, fmtDuration(item.durationSec) + ' · ' + (item.mode === 'dialogue' ? (item.speakerCount || (item.speakers || []).length || 2) + ' 人对话 · ' : '') + engineLabel(engines, item.engine) + ' · ' + fmtDate(item.createdAt))))
              : h('div', { className: 'evw-side-empty' }, booting ? '加载中…' : (items.length ? '没有匹配的音频' : '还没有音频，先在右侧输入一段英文生成。'))),
          h('div', { className: 'evw-side-foot' },
            h('div', { className: 'evw-side-foot-row' },
              h('span', { className: 'evw-side-foot-path', title: (bootState && bootState.libraryRoot) || '' }, '资料目录：' + ((bootState && bootState.libraryRoot) || '加载中…')),
              h('button', { type: 'button', className: 'evw-btn evw-btn-ghost', onClick: chooseDirectory }, '切换')),
            h('span', { className: 'evw-hint' }, '连续音频与逐句片段都保存在该目录。')))
      }

      function renderEngineChips() {
        return h('div', { className: 'evw-seg', role: 'group', 'aria-label': '语音引擎' },
          engines.map((engine) => h('button', {
            key: engine.id,
            type: 'button',
            className: 'evw-seg-btn' + (engineId === engine.id ? ' evw-seg-btn-active' : ''),
            onClick: () => switchEngine(engine.id),
            disabled: !engine.available,
            title: engine.description,
          },
            h('span', { className: 'evw-dot' + (engine.available ? '' : ' evw-dot-off') }),
            h('span', null, engine.label))))
      }

      function renderSpeed() {
        return h('div', { className: 'evw-field' },
          h('div', { className: 'evw-field-label' }, h('span', null, '语速'), h('span', { className: 'evw-speed-val' }, speed.toFixed(2) + '×')),
          h('div', { className: 'evw-row' },
            h('div', { className: 'evw-speed' },
              h('input', {
                className: 'evw-range',
                type: 'range',
                min: 0.6,
                max: 1.4,
                step: 0.05,
                value: speed,
                onChange: (event) => setSpeed(Number(event.target.value)),
                'aria-label': '语速',
              }),
              h('span', { className: 'evw-speed-val' }, speed.toFixed(2) + '×')),
            h('div', { className: 'evw-chips' },
              SPEED_PRESETS.map((preset) => h('button', {
                key: preset.value,
                type: 'button',
                className: 'evw-chip',
                onClick: () => setSpeed(preset.value),
              }, preset.label)))))
      }

      function renderProgressFoot() {
        if (job) {
          return h('div', { className: 'evw-progress' },
            h('div', { className: 'evw-progress-head' },
              h('span', { className: 'evw-progress-text' }, job.stage || '正在合成…'),
              h('span', { className: 'evw-card-note' }, Math.round((job.progress || 0) * 100) + '% · ' + fmtDuration((job.elapsedMs || 0) / 1000))),
            h('div', { className: 'evw-bar' }, h('div', { className: 'evw-bar-fill', style: { width: Math.max(2, Math.round((job.progress || 0) * 100)) + '%' } })),
            h('div', { className: 'evw-form-foot' },
              h('button', { type: 'button', className: 'evw-btn', onClick: cancelJob }, '取消'),
              h('span', { className: 'evw-hint' }, mode === 'dialogue'
                ? '正在逐个角色合成，角色越多需要等越久一些。'
                : (engineId === 'kokoro' ? '本地模型首次加载约 3 秒；长文本需要等一会儿。' : '正在生成，请稍候…'))))
        }
        const dialogueMode = mode === 'dialogue'
        const disabled = generating || (dialogueMode ? !dialogueCheck.ok : !text.trim())
        return h('div', { className: 'evw-form-foot' },
          h('button', {
            type: 'button',
            className: 'evw-btn evw-btn-primary evw-generate',
            onClick: dialogueMode ? generateDialogue : generateSingle,
            disabled,
          }, generating ? '正在生成…' : (dialogueMode ? '生成对话' : '生成音频')),
          h('span', { className: 'evw-hint' }, dialogueMode
            ? (dialogueCheck.ok ? dialogueCheck.message + ' · 输出整段对话 + 逐句片段' : dialogueCheck.message)
            : '输出：连续版 1 个 + 逐句片段 N 个，保存在资料目录。'))
      }

      function renderSingleCards() {
        return [
          h('div', { className: 'evw-card', key: 'single-text' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '1 · 输入英文'),
              h('span', { className: 'evw-card-note' }, text.length + ' / 6000 字符')),
            h('div', { className: 'evw-field' },
              h('textarea', {
                className: 'evw-textarea',
                value: text,
                placeholder: 'Paste or type the English you want to practice, for example:\n\nLearning English is a journey, not a race. Listen closely, repeat aloud, and notice the rhythm of natural American speech.',
                onChange: (event) => setText(event.target.value),
                spellCheck: false,
                'aria-label': '要朗读的英文文本',
              })),
            h('div', { className: 'evw-chips' },
              ((bootState && bootState.samples) || []).map((sample) => h('button', {
                key: sample.label,
                type: 'button',
                className: 'evw-chip',
                onClick: () => applySample(sample),
              }, '示例 · ' + sample.label)),
              h('button', {
                type: 'button',
                className: 'evw-chip',
                onClick: () => { setText(''); setJob(null); setError(null) },
              }, '清空')),
            h('p', { className: 'evw-hint' }, '支持段落与多句；会自动切句并生成逐句跟读片段。')),
          h('div', { className: 'evw-card', key: 'single-engine' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '2 · 选择引擎与音色'),
              h('span', { className: 'evw-card-note' }, currentEngine ? currentEngine.short : '')),
            renderEngineChips(),
            h('div', { className: 'evw-voice-grid' },
              voices.map((voice) => h('button', {
                key: voice.id,
                type: 'button',
                className: 'evw-voice' + (voiceId === voice.id ? ' evw-voice-active' : ''),
                onClick: () => setVoiceId(voice.id),
              },
                h('span', { className: 'evw-voice-name' },
                  h('span', null, voice.label),
                  voice.gender === 'female' ? h('span', { className: 'evw-tag' }, '女') : h('span', { className: 'evw-tag' }, '男'),
                  voice.recommended ? h('span', { className: 'evw-tag' }, '推荐') : null),
                h('span', { className: 'evw-voice-desc' }, voice.description || '')))),
            renderSpeed()),
        ]
      }

      function renderSpeakerCard(speaker, index) {
        const color = speakerColor(index)
        return h('div', { className: 'evw-speaker-card', key: speaker.key, style: { borderLeftColor: color } },
          h('div', { className: 'evw-speaker-head' },
            h('span', { className: 'evw-avatar', style: { background: color } }, speaker.key),
            h('input', {
              className: 'evw-speaker-name',
              value: speaker.name,
              placeholder: '角色名',
              maxLength: 24,
              onChange: (event) => updateSpeaker(speaker.key, { name: event.target.value }),
              'aria-label': '角色 ' + speaker.key + ' 的名字',
            }),
            speakers.length > 2
              ? h('button', {
                type: 'button',
                className: 'evw-speaker-remove',
                onClick: () => removeSpeaker(speaker.key),
                title: '删除这个角色',
                'aria-label': '删除角色 ' + speaker.key,
              }, '✕')
              : null),
          h('select', {
            className: 'evw-speaker-select',
            value: speaker.voice,
            onChange: (event) => updateSpeaker(speaker.key, { voice: event.target.value }),
            'aria-label': '角色 ' + speaker.key + ' 的音色',
          },
            voices.map((voice) => h('option', {
              key: voice.id,
              value: voice.id,
              disabled: speakers.some((other) => other.key !== speaker.key && other.voice === voice.id),
            }, voice.label + ' · ' + (voice.gender === 'female' ? '女声' : '男声') + (voice.description ? ' · ' + voice.description : '')))))
      }

      function renderDialogueCards() {
        return [
          h('div', { className: 'evw-card', key: 'dlg-speakers' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '1 · 角色与音色'),
              h('span', { className: 'evw-card-note' }, '每个角色必须用不同音色')),
            h('div', { className: 'evw-dialogue-grid' }, speakers.map(renderSpeakerCard)),
            h('div', { className: 'evw-actions' },
              speakers.length < 4
                ? h('button', { type: 'button', className: 'evw-btn', onClick: addSpeaker }, '＋ 添加角色')
                : h('span', { className: 'evw-hint' }, '界面最多 4 个角色；更多角色可以让 AI 用工具生成。'),
              h('span', { className: 'evw-hint' }, '角色 A/B/C/D 会贯穿整段对话。'))),
          h('div', { className: 'evw-card', key: 'dlg-script' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '2 · 对话台词'),
              h('span', { className: 'evw-card-note' }, dialogueParse.lines.length + ' 句 / 60')),
            h('div', { className: 'evw-chips' },
              ((bootState && bootState.dialogueSamples) || []).map((sample) => h('button', {
                key: sample.label,
                type: 'button',
                className: 'evw-chip',
                onClick: () => applyDialogueSample(sample),
              }, '示例 · ' + sample.label)),
              h('button', {
                type: 'button',
                className: 'evw-chip',
                onClick: () => { setDialogueScript(''); setJob(null); setError(null) },
              }, '清空')),
            h('textarea', {
              className: 'evw-textarea evw-textarea-script',
              value: dialogueScript,
              placeholder: 'A: Hi, could I get a medium latte, please?\nB: Sure. Would you like it hot or iced?\nA: Iced, please.\nB: No problem. Anything else?',
              onChange: (event) => setDialogueScript(event.target.value),
              spellCheck: false,
              'aria-label': '多人对话台词',
            }),
            h('div', { className: 'evw-script-status' + (dialogueCheck.ok ? ' evw-script-ok' : ' evw-script-error'), role: 'status' },
              h('span', null, dialogueCheck.ok ? '✓ ' : '⚠️ '),
              h('span', null, dialogueCheck.message)),
            h('p', { className: 'evw-hint' }, '每行一句，写成 "A: ..." 或 "Emma: ..."；说话人要和上面的角色对应。')),
          h('div', { className: 'evw-card', key: 'dlg-engine' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '3 · 引擎与语速'),
              h('span', { className: 'evw-card-note' }, currentEngine ? currentEngine.short : '')),
            renderEngineChips(),
            renderSpeed()),
        ]
      }

      function renderForm() {
        return h('div', { className: 'evw-page' },
          h('div', { className: 'evw-page-head' },
            h('h2', { className: 'evw-page-title' }, '把英文变成可跟读的美音'),
            h('p', { className: 'evw-page-desc' }, '单人朗读，或让 2–4 个角色用不同音色演一段对话；可调语速、逐句循环跟读。')),
          h('div', { className: 'evw-mode-tabs', role: 'tablist', 'aria-label': '生成模式' },
            h('button', {
              type: 'button',
              role: 'tab',
              'aria-selected': mode === 'single',
              className: 'evw-mode-tab' + (mode === 'single' ? ' evw-mode-tab-active' : ''),
              onClick: () => switchMode('single'),
            }, '单人朗读'),
            h('button', {
              type: 'button',
              role: 'tab',
              'aria-selected': mode === 'dialogue',
              className: 'evw-mode-tab' + (mode === 'dialogue' ? ' evw-mode-tab-active' : ''),
              disabled: !serverFeatures.dialogue,
              title: serverFeatures.dialogue ? '多人对话，每人不同音色' : '重启 DSH 后启用',
              onClick: () => {
                if (!serverFeatures.dialogue) { showToast('多人对话需要重启 DSH 后启用'); return }
                switchMode('dialogue')
              },
            }, '多人对话' + (serverFeatures.dialogue ? '' : '（重启后启用）'))),
          !bootState || !bootState.ready
            ? h('div', { className: 'evw-notice evw-notice-warn' },
              h('span', null, '⚠️'),
              h('span', null, (bootState && bootState.reason) || '本地 Kokoro 引擎尚未就绪：仍可使用 Edge 免费语音；运行插件 scripts/setup_engine.sh 可下载本地模型。'))
            : null,
          mode === 'dialogue' ? renderDialogueCards() : renderSingleCards(),
          renderProgressFoot())
      }

      function renderSentenceRow(sentence, index) {
        const active = activeSentence === index
        const isPlaying = playing && playing.kind === 'sentence' && playing.index === index
        return h('div', { key: index, className: 'evw-sent' + (active ? ' evw-sent-active' : '') },
          h('button', {
            type: 'button',
            className: 'evw-sent-play',
            onClick: () => toggleSentence(index),
            'aria-label': (isPlaying ? '暂停' : '播放') + '第 ' + (index + 1) + ' 句',
            title: isPlaying ? '暂停' : '播放本句',
          }, isPlaying ? '❚❚' : '▶'),
          h('div', { className: 'evw-sent-body' },
            h('span', { className: 'evw-sent-text' }, sentence.text),
            sentence.phonemes && showPhonemes
              ? h('span', { className: 'evw-sent-phon' }, '/' + sentence.phonemes + '/')
              : null,
            h('span', { className: 'evw-sent-meta' },
              h('span', null, '#' + (index + 1)),
              h('span', null, fmtDuration(sentence.durationSec)),
              h('span', null, '起点 ' + fmtDuration(sentence.startSec)))),
          h('button', {
            type: 'button',
            className: 'evw-sent-loop' + (loopIndex === index ? ' evw-sent-loop-on' : ''),
            onClick: () => toggleLoop(index),
            'aria-label': loopIndex === index ? '取消循环' : '循环本句',
            title: '循环本句',
          }, loopIndex === index ? '↻ 循环中' : '↻'))
      }

      function renderPlayerCard() {
        return h('div', { className: 'evw-card' },
          h('div', { className: 'evw-player' },
            h('audio', {
              ref: audioRef,
              controls: true,
              preload: 'metadata',
              src: audioUrl(detail.id, detail.fullFile),
              onTimeUpdate: onTimeUpdate,
              onEnded: onAudioEnded,
              onPlay: () => setPlaying((current) => current || { kind: 'full', index: -1 }),
              onPause: () => setPlaying(null),
            })),
          h('div', { className: 'evw-actions' },
            h('button', { type: 'button', className: 'evw-btn evw-btn-primary', onClick: () => playAudio('full', detail.fullFile, -1, 0) }, '▶ 播放全部'),
            h('button', { type: 'button', className: 'evw-btn', onClick: () => openFolder(detail.id), disabled: busyAction === 'open' }, '打开文件夹'),
            h('a', { className: 'evw-btn', href: audioUrl(detail.id, detail.fullFile), download: (detail.title || 'english') + '.mp3' }, '下载音频'),
            h('button', { type: 'button', className: 'evw-btn', onClick: copyText }, '复制文本'),
            h('button', { type: 'button', className: 'evw-btn evw-btn-danger', onClick: () => deleteItem(detail.id), disabled: busyAction === 'delete' }, '删除')))
      }

      function renderStopRow() {
        return h('div', { className: 'evw-actions' },
          h('button', { type: 'button', className: 'evw-btn evw-btn-ghost', onClick: () => setShowPhonemes(!showPhonemes) }, showPhonemes ? '隐藏音标' : '显示音标'),
          h('button', { type: 'button', className: 'evw-btn evw-btn-ghost', onClick: () => { setLoopIndex(-1); setPlaying(null); try { audioRef.current?.pause() } catch { /* ignore */ } } }, '停止'))
      }

      function renderLineRow(line, index) {
        const active = activeSentence === index
        const isPlaying = playing && playing.kind === 'sentence' && playing.index === index
        const speakersList = (detail && detail.speakers) || []
        const speakerIndex = Math.max(0, speakersList.findIndex((speaker) => speaker.key === line.speaker))
        const color = speakerColor(speakerIndex)
        return h('div', {
          key: index,
          className: 'evw-sent evw-line' + (active ? ' evw-sent-active' : ''),
          style: { borderLeftColor: color },
        },
          h('button', {
            type: 'button',
            className: 'evw-sent-play',
            onClick: () => toggleSentence(index),
            'aria-label': (isPlaying ? '暂停' : '播放') + '第 ' + (index + 1) + ' 句',
            title: isPlaying ? '暂停' : '播放本句',
          }, isPlaying ? '❚❚' : '▶'),
          h('div', { className: 'evw-sent-body' },
            h('div', { className: 'evw-line-head' },
              h('span', { className: 'evw-avatar evw-avatar-sm', style: { background: color } }, line.speaker),
              h('span', { className: 'evw-line-name' }, line.speakerName || line.speaker),
              h('span', { className: 'evw-line-voice' }, voiceLabel(allVoices, line.voice))),
            h('span', { className: 'evw-sent-text' }, line.text),
            line.phonemes && showPhonemes
              ? h('span', { className: 'evw-sent-phon' }, '/' + line.phonemes + '/')
              : null,
            h('span', { className: 'evw-sent-meta' },
              h('span', null, '#' + (index + 1)),
              h('span', null, fmtDuration(line.durationSec)),
              h('span', null, '起点 ' + fmtDuration(line.startSec)))),
          h('button', {
            type: 'button',
            className: 'evw-sent-loop' + (loopIndex === index ? ' evw-sent-loop-on' : ''),
            onClick: () => toggleLoop(index),
            'aria-label': loopIndex === index ? '取消循环' : '循环本句',
            title: '循环本句',
          }, loopIndex === index ? '↻ 循环中' : '↻'))
      }

      function renderSingleDetail() {
        const voicesCatalog = allVoices
        return h('div', { className: 'evw-page' },
          h('div', { className: 'evw-page-head' },
            h('h2', { className: 'evw-page-title' }, detail.title || '未命名音频'),
            h('div', { className: 'evw-meta' },
              h('span', { className: 'evw-pill' }, fmtDuration(detail.durationSec)),
              h('span', { className: 'evw-pill' }, detail.sentenceCount + ' 句'),
              h('span', { className: 'evw-pill' }, engineLabel(engines, detail.engine) + ' · ' + voiceLabel(voicesCatalog, detail.voice)),
              h('span', { className: 'evw-pill' }, '语速 ' + Number(detail.speed || 0.95).toFixed(2) + '×'),
              h('span', { className: 'evw-pill' }, fmtDate(detail.createdAt)))),
          renderPlayerCard(),
          h('div', { className: 'evw-card' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '逐句跟读'),
              h('span', { className: 'evw-card-note' }, '点 ▶ 播放单句；↻ 循环本句')),
            renderStopRow(),
            h('div', { className: 'evw-sentences' }, (detail.sentences || []).map(renderSentenceRow))),
          h('div', { className: 'evw-card' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '原文'),
              h('span', { className: 'evw-card-note' }, '保存于 ' + (detail.folder || (bootState && bootState.libraryRoot) || ''))),
            h('div', { className: 'evw-sent-text', style: { whiteSpace: 'pre-wrap' } }, detail.text || '')),
          h('div', { className: 'evw-form-foot' },
            h('button', { type: 'button', className: 'evw-btn', onClick: () => { setView('new'); setJob(null); setDetail(null); setSelectedId(null) } }, '← 再生成一条')))
      }

      function renderDialogueDetail() {
        const speakersList = detail.speakers || []
        return h('div', { className: 'evw-page' },
          h('div', { className: 'evw-page-head' },
            h('h2', { className: 'evw-page-title' }, detail.title || '未命名对话'),
            h('div', { className: 'evw-meta' },
              h('span', { className: 'evw-pill' }, '🎭 多人对话 · ' + speakersList.length + ' 人'),
              h('span', { className: 'evw-pill' }, fmtDuration(detail.durationSec)),
              h('span', { className: 'evw-pill' }, (detail.lines || []).length + ' 句'),
              h('span', { className: 'evw-pill' }, engineLabel(engines, detail.engine)),
              h('span', { className: 'evw-pill' }, '语速 ' + Number(detail.speed || 0.95).toFixed(2) + '×'),
              h('span', { className: 'evw-pill' }, fmtDate(detail.createdAt))),
            h('div', { className: 'evw-speaker-legend' },
              speakersList.map((speaker, index) => h('span', { key: speaker.key, className: 'evw-speaker-chip' },
                h('span', { className: 'evw-avatar evw-avatar-sm', style: { background: speakerColor(index) } }, speaker.key),
                h('span', null, speaker.name || speaker.key),
                h('span', { className: 'evw-speaker-chip-voice' }, voiceLabel(allVoices, speaker.voice)))))),
          renderPlayerCard(),
          h('div', { className: 'evw-card' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '对话台词'),
              h('span', { className: 'evw-card-note' }, '点 ▶ 播放单句；↻ 循环本句')),
            renderStopRow(),
            h('div', { className: 'evw-sentences' }, (detail.lines || []).map(renderLineRow))),
          h('div', { className: 'evw-card' },
            h('div', { className: 'evw-card-head' },
              h('h3', { className: 'evw-card-title' }, '完整脚本'),
              h('span', { className: 'evw-card-note' }, '保存于 ' + (detail.folder || (bootState && bootState.libraryRoot) || ''))),
            h('div', { className: 'evw-sent-text', style: { whiteSpace: 'pre-wrap' } }, detail.text || '')),
          h('div', { className: 'evw-form-foot' },
            h('button', { type: 'button', className: 'evw-btn', onClick: () => { setView('new'); setJob(null); setDetail(null); setSelectedId(null); switchMode('dialogue') } }, '← 再生成一段对话')))
      }

      function renderDetail() {
        if (!detail) {
          return h('div', { className: 'evw-center' }, h('span', { className: 'evw-spinner' }), '正在加载音频…')
        }
        return detail.mode === 'dialogue' ? renderDialogueDetail() : renderSingleDetail()
      }

      function renderMain() {
        if (booting) return h('div', { className: 'evw-center' }, h('span', { className: 'evw-spinner' }), '正在加载工作台…')
        if (view === 'detail') return renderDetail()
        if (!items.length && !text) {
          return h('div', { className: 'evw-page' },
            h('div', { className: 'evw-empty' },
              h('div', { className: 'evw-empty-icon' }, '🎧'),
              h('h2', { className: 'evw-empty-title' }, '一段英文，变成可以跟读的美音'),
              h('p', { className: 'evw-empty-text' }, '本地 Kokoro 模型 + 免费在线语音双引擎；单人朗读或多人对话，连续版 + 逐句版一起生成，适合精听和模仿。'),
              h('ol', { className: 'evw-empty-steps' },
                h('li', null, '1 · 粘贴你想练的英文，或写一段 A/B 对话'),
                h('li', null, '2 · 多人对话时给每个角色选不同音色'),
                h('li', null, '3 · 生成后逐句播放、循环跟读')),
              h('div', { className: 'evw-actions' },
                h('button', { type: 'button', className: 'evw-btn evw-btn-primary evw-generate', onClick: () => setText((bootState && bootState.sampleText) || '') }, '用示例文本开始'),
                serverFeatures.dialogue
                  ? h('button', { type: 'button', className: 'evw-btn', onClick: () => { switchMode('dialogue'); setDialogueScript(((bootState && bootState.dialogueSamples) || [])[0]?.script || '') } }, '试试多人对话')
                  : null)))
        }
        return renderForm()
      }

      return h('div', { className: 'evw-root', 'data-evw-root': '' },
        h('style', null, STYLE),
        h('header', { className: 'evw-toolbar', 'data-dsh-workbench-toolbar': '' },
          h('div', { className: 'evw-brand' },
            h('span', { className: 'evw-brand-icon' }, h(IconHeadphones, { size: 15 })),
            h('span', { className: 'evw-brand-title' }, '英语口语工坊'),
            h('span', { className: 'evw-brand-sub', title: (bootState && bootState.libraryRoot) || '' }, (bootState && bootState.libraryRoot) || '美式英语 · 逐句跟读')),
          h('div', { className: 'evw-toolbar-actions' },
            h('button', { type: 'button', className: 'evw-btn', onClick: () => { retry(); refreshItems() } }, '刷新'),
            h('button', { type: 'button', className: 'evw-btn', onClick: () => openFolder(null) }, '打开文件夹'),
            h('button', { type: 'button', className: 'evw-btn evw-btn-primary', onClick: () => { setView('new'); setDetail(null); setSelectedId(null); setJob(null) } }, '新建音频'))),
        error ? h('div', { className: 'evw-errorbar' },
          h('span', null, '⚠️'),
          h('span', { className: 'evw-error-text' }, error),
          h('button', { type: 'button', className: 'evw-btn', onClick: retry }, '重试'),
          h('button', { type: 'button', className: 'evw-btn evw-btn-ghost', onClick: () => setError(null) }, '关闭')) : null,
        h('div', { className: 'evw-body' },
          renderSidebar(),
          h('div', { className: 'evw-side-narrow' },
            h('select', {
              className: 'evw-search',
              value: selectedId || '',
              onChange: (event) => openDetail(event.target.value),
              'aria-label': '选择音频',
            },
              h('option', { value: '' }, '音频库（' + items.length + '）'),
              items.map((item) => h('option', { key: item.id, value: item.id }, item.title || item.id)))),
          h('main', { className: 'evw-main' }, renderMain())),
        toast ? h('div', { className: 'evw-toast', role: 'status', 'aria-live': 'polite' }, toast.message) : null)
    }

    function apply(ctx) {
      const uiWorkspace = ctx.get('uiWorkspace')
      const slots = ctx.get('slots')
      const workbenchService = ctx.get('desktopWorkbenches')
      const workspace = {
        pickDirectory: function () {
          if (!uiWorkspace || typeof uiWorkspace.pickDirectory !== 'function') {
            return Promise.reject(new Error('当前宿主版本不支持选择文件夹。'))
          }
          return uiWorkspace.pickDirectory()
        },
      }
      function BusinessPanel(props) {
        const input = props || {}
        return h(Panel, {
          service: input.service,
          entry: input.entry,
          active: input.active,
          conversation: input.conversation,
          workspace,
        })
      }
      function MainPanel() {
        return h(Panel, {
          service: workbenchService,
          workspace,
          standalone: true,
          conversation: null,
          active: true,
        })
      }
      ctx.effect(function () {
        return ctx.desktopWorkbenches.register({
          title: '英语口语工坊',
          description: '输入英文，生成流利美式英语口语音频；连续版 + 逐句跟读，本地 Kokoro 模型 / 免费在线语音',
          icon: '🎧',
          category: '学习成长',
          customFrame: true,
          headerLayout: 'compact',
        }, BusinessPanel)
      })
      if (slots && typeof slots.register === 'function') {
        // 左侧栏入口：order 40 排在「Vibe 视频工作台」（order 30）下方
        ctx.effect(function () {
          return slots.register({
            name: 'sidebar.panellist',
            id: 'english-voice',
            order: 40,
            label: '英语口语工坊',
          }, Glyph)
        })
        ctx.effect(function () {
          return slots.register({ name: 'main', key: 'english-voice' }, MainPanel)
        })
      }
    }

    return { apply, inject: ['desktopWorkbenches', 'uiWorkspace', 'slots'] }
  },
})
