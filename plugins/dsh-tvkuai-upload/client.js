/**
 * Browser half of DSH TVKuai Upload.
 *
 * A sidebar-footer button opens one theme-aware dialog. All network work goes
 * through the Host routes in index.js, so the browser never embeds the
 * projector's HTTP page and never needs Local Network Access permission.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-tvkuai-upload',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'tvkuaiUpload'
    const POLL_INTERVAL_MS = 10_000
    const MAX_APK_BYTES = 6114 * 1024 * 1024

    const ZH = {
      'trigger.label': '传投影仪',
      'trigger.title': '发送 APK 到当贝投影仪',
      'panel.title': '当贝投影仪快传',
      'panel.subtitle': '直接发现当贝投影仪并发送 APK',
      'panel.close': '关闭发送面板',
      'status.detecting': '正在查找投影仪…',
      'status.detectingHint': '正在扫描同一局域网里的当贝投影仪快传助手接收端，通常只需几秒。',
      'status.online': '投影仪在线',
      'status.onlineHint': '已找到可以接收 APK 的快传助手。',
      'status.offline': '未找到投影仪',
      'status.offlineHint': '请确认投影仪已开机、打开了快传助手，并与这台电脑在同一局域网。面板会自动继续检测。',
      'status.error': '检测失败',
      'status.errorHint': '无法从本机 DSH 获取投影仪状态，请确认插件仍已启用。',
      'status.noLan': '这台电脑没有连入可扫描的局域网',
      'status.noLanHint': '请检查 Wi-Fi 或网线连接；当前没有找到可用于发现投影仪的私有 IPv4 地址。',
      'status.auto': '每 10 秒自动检测',
      'action.refresh': '重新检测',
      'action.refreshing': '检测中…',
      'device.headingOne': '已发现投影仪',
      'device.heading': '已发现 {count} 台投影仪，请选择一台',
      'device.fallback': '当贝投影仪（快传助手）',
      'device.online': '在线',
      'upload.heading': '发送 APK',
      'upload.explainer': '选择文件后会立即开始发送。文件只在这台电脑和投影仪之间传输。',
      'upload.target': '将发送到 {name}（{address}）',
      'upload.choose': '选择 APK 文件',
      'upload.chooseAgain': '再传一个 APK',
      'upload.chooseRetry': '重新选择 APK',
      'upload.uploading': '正在发送…',
      'upload.limit': '仅支持 .apk 文件 · 单个最大 6114 MiB',
      'upload.whileOffline': '投影仪上线后才能发送',
      'upload.cancel': '取消发送',
      'upload.announceUploading': '正在发送 {name}',
      'upload.progressLabel': '正在发送 {name}',
      'upload.transferring': '正在交给本机发送服务… {percent}%',
      'upload.receiving': '投影仪正在接收，请稍候…',
      'upload.receivingNote': '大文件需要一点时间，请保持投影仪停留在快传助手页面。',
      'upload.successTitle': '发送成功',
      'upload.successDetail': '{name} 已发送到投影仪',
      'upload.successMeta': '{size} · 用时 {seconds} 秒',
      'upload.successHint': '如果投影仪屏幕弹出安装确认，请在投影仪上确认。',
      'upload.failedTitle': '发送失败',
      'upload.failedHint': '可以重新选择文件再试。',
      'upload.cancelledTitle': '已取消发送',
      'upload.cancelledHint': '文件没有完整发送，可以重新选择后再试。',
      'footer.direct': '只发送到投影仪，不会上传到 tvkuai.com',
      'error.not-apk': '只能发送 .apk 文件。',
      'error.empty-file': '这个文件是空的，无法发送。',
      'error.too-large': '文件超过投影仪支持的 6114 MiB 上限。',
      'error.projector-offline': '投影仪已离线或离开了快传助手页面。',
      'error.upload-timeout': '投影仪长时间没有响应，发送超时。',
      'error.projector-rejected': '投影仪拒绝了这次发送，请查看投影仪屏幕。',
      'error.upload-interrupted': '发送中断，请保持投影仪停留在快传助手页面后重试。',
      'error.network-error': '无法连接本机 DSH 发送服务，请确认插件仍已启用。',
      'error.unauthorized': 'DSH 拒绝了发送请求，请刷新页面或重新打开面板后再试。',
      'error.server-error': '本机发送服务出错，文件没有发出去。请重新启用插件后再试。',
      'error.size-mismatch': '传输不完整，文件没有全部到达投影仪，请重试。',
      'error.bad-file-name': '文件名无效，请重命名后再试。',
      'error.unknown': '发送没有完成（{detail}）。',
      'error.detailEmpty': '未知错误',
    }

    const EN = {
      'trigger.label': 'Send to projector',
      'trigger.title': 'Send an APK to the Dangbei projector',
      'panel.title': 'Dangbei projector quick send',
      'panel.subtitle': 'Find a projector and send an APK directly',
      'panel.close': 'Close upload panel',
      'status.detecting': 'Looking for a projector…',
      'status.detectingHint': 'Scanning this local network for a running 快传助手 receiver. This usually takes a few seconds.',
      'status.online': 'Projector online',
      'status.onlineHint': 'A 快传助手 receiver is ready to accept APKs.',
      'status.offline': 'No projector found',
      'status.offlineHint': 'Make sure the projector is on, has 快传助手 open, and is on the same local network as this computer. The panel keeps checking automatically.',
      'status.error': 'Check failed',
      'status.errorHint': 'Could not read projector status from the local DSH host. Make sure the plugin is still enabled.',
      'status.noLan': 'This computer is not on a scannable local network',
      'status.noLanHint': 'Check the Wi-Fi or Ethernet connection. No private IPv4 address is currently available for finding the projector.',
      'status.auto': 'Checks automatically every 10 seconds',
      'action.refresh': 'Check again',
      'action.refreshing': 'Checking…',
      'device.headingOne': 'Projector found',
      'device.heading': '{count} projectors found — choose one',
      'device.fallback': '快传助手 projector',
      'device.online': 'Online',
      'upload.heading': 'Send an APK',
      'upload.explainer': 'Sending starts as soon as you pick a file. The file only travels between this computer and the projector.',
      'upload.target': 'Sending to {name} ({address})',
      'upload.choose': 'Choose APK file',
      'upload.chooseAgain': 'Send another APK',
      'upload.chooseRetry': 'Choose APK again',
      'upload.uploading': 'Sending…',
      'upload.limit': 'APK files only · up to 6114 MiB each',
      'upload.whileOffline': 'A projector must be online before sending',
      'upload.cancel': 'Cancel sending',
      'upload.announceUploading': 'Sending {name}',
      'upload.progressLabel': 'Sending {name}',
      'upload.transferring': 'Handing off to the local upload service… {percent}%',
      'upload.receiving': 'The projector is receiving the file…',
      'upload.receivingNote': 'Larger files take a moment. Keep 快传助手 open on the projector.',
      'upload.successTitle': 'Sent',
      'upload.successDetail': '{name} was sent to the projector',
      'upload.successMeta': '{size} · finished in {seconds} s',
      'upload.successHint': 'If the projector shows an install confirmation, accept it there.',
      'upload.failedTitle': 'Sending failed',
      'upload.failedHint': 'Choose the file again to retry.',
      'upload.cancelledTitle': 'Sending cancelled',
      'upload.cancelledHint': 'The file was not sent completely. Choose it again to retry.',
      'footer.direct': 'Sent only to the projector — never uploaded to tvkuai.com',
      'error.not-apk': 'Only .apk files can be sent.',
      'error.empty-file': 'This file is empty and cannot be sent.',
      'error.too-large': 'The file is larger than the projector’s 6114 MiB limit.',
      'error.projector-offline': 'The projector went offline or left the 快传助手 screen.',
      'error.upload-timeout': 'The projector stopped responding and the send timed out.',
      'error.projector-rejected': 'The projector rejected this send. Check its screen.',
      'error.upload-interrupted': 'The send was interrupted. Keep 快传助手 open on the projector and try again.',
      'error.network-error': 'Could not reach the local DSH send service. Make sure the plugin is still enabled.',
      'error.unauthorized': 'DSH rejected the send request. Refresh the page or reopen this panel, then try again.',
      'error.server-error': 'The local send service failed to deliver the file. Re-enable the plugin and try again.',
      'error.size-mismatch': 'The transfer was incomplete and the whole file did not reach the projector. Try again.',
      'error.bad-file-name': 'That filename is not valid. Rename the file and try again.',
      'error.unknown': 'The send did not finish ({detail}).',
      'error.detailEmpty': 'unknown error',
    }

    // ------------------------------------------------------------ open store

    let panelOpen = false
    const openListeners = new Set()

    function setPanelOpen(next) {
      if (panelOpen === next) return
      panelOpen = next
      for (const listener of [...openListeners]) listener()
    }

    function usePanelOpen() {
      const [open, setOpen] = React.useState(panelOpen)
      React.useEffect(() => {
        const sync = () => setOpen(panelOpen)
        openListeners.add(sync)
        sync()
        return () => { openListeners.delete(sync) }
      }, [])
      return open
    }

    // --------------------------------------------------------------- helpers

    /** Human-readable binary size; kept deliberately short for the small transfer row. */
    function formatBytes(bytes) {
      const value = Number(bytes)
      if (!Number.isFinite(value) || value < 0) return ''
      if (value < 1024) return Math.round(value) + ' B'
      const units = ['KiB', 'MiB', 'GiB']
      let amount = value
      let unit = -1
      do {
        amount /= 1024
        unit += 1
      } while (amount >= 1024 && unit < units.length - 1)
      const digits = amount >= 100 ? 0 : amount >= 10 ? 1 : 2
      return amount.toFixed(digits) + ' ' + units[unit]
    }

    function isApkName(name) {
      return typeof name === 'string' && /\.apk$/i.test(name)
    }

    function deviceName(t, device) {
      const name = device !== null && device !== undefined && typeof device.name === 'string' ? device.name.trim() : ''
      return name === '' ? t('device.fallback') : name
    }

    function uploadErrorText(t, upload) {
      const code = typeof upload.errorCode === 'string' ? upload.errorCode : 'unknown'
      const key = 'error.' + code
      const direct = t(key)
      if (direct !== key) return direct
      const detail = typeof upload.detail === 'string' && upload.detail !== ''
        ? upload.detail
        : upload.status > 0 ? 'HTTP ' + String(upload.status) : t('error.detailEmpty')
      return t('error.unknown', { detail: String(detail).slice(0, 160) })
    }

    // -------------------------------------------------------------------- CSS

    const CSS = `
.tvkuai-trigger {
  box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  flex: 0 0 auto; height: 32px; margin: 0; padding: 0 8px; border: 0; border-radius: 8px;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; cursor: pointer;
}
@media (hover: hover) { .tvkuai-trigger:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); } }
.tvkuai-trigger:focus-visible, .tvkuai-primary:focus-visible, .tvkuai-refresh:focus-visible, .tvkuai-cancel:focus-visible,
.tvkuai-close:focus-visible, .tvkuai-device:focus-visible {
  outline: none; box-shadow: inset 0 0 0 2px var(--dsw-alias-brand-primary);
}
.tvkuai-sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}
.tvkuai-backdrop {
  position: fixed; inset: 0; z-index: 2000; box-sizing: border-box;
  display: flex; align-items: center; justify-content: center; padding: 24px;
  pointer-events: auto;
}
.tvkuai-backdrop::before {
  content: ''; position: absolute; inset: 0; background: var(--dsw-alias-bg-overlay); opacity: .74;
}
.tvkuai-panel {
  position: relative; z-index: 1; display: flex; flex-direction: column; box-sizing: border-box;
  width: min(520px, 100%); max-height: calc(100vh - 32px); overflow: auto; padding: 24px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 16px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  box-shadow: var(--dsw-elevation-panel, none); font-family: var(--dsw-font-family, inherit);
  font-size: 14px; line-height: 1.5; text-align: left; cursor: default; outline: none;
}
.tvkuai-header { display: flex; align-items: flex-start; gap: 12px; }
.tvkuai-mark {
  display: flex; align-items: center; justify-content: center; flex: 0 0 auto; width: 42px; height: 42px;
  border-radius: 12px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-brand-primary);
}
.tvkuai-title { margin: 0; font-size: 18px; font-weight: 600; line-height: 1.35; letter-spacing: 0; }
.tvkuai-subtitle { margin: 3px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.45; }
.tvkuai-close {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; margin-left: auto;
  width: 30px; height: 30px; padding: 0; border: 0; border-radius: 8px;
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
}
@media (hover: hover) { .tvkuai-close:not(:disabled):hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); } }
.tvkuai-close:disabled { opacity: .38; cursor: default; }
.tvkuai-status {
  display: flex; align-items: flex-start; gap: 12px; margin-top: 20px; padding: 14px 14px 14px 16px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-2);
}
.tvkuai-status-icon {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  width: 30px; height: 30px; box-sizing: border-box; border-radius: 50%;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-brand-primary);
}
.tvkuai-status.tone-online .tvkuai-status-icon { color: var(--dsw-alias-state-success-primary); }
.tvkuai-status.tone-offline .tvkuai-status-icon { color: var(--dsw-alias-state-warn-primary); }
.tvkuai-status.tone-error .tvkuai-status-icon { color: var(--dsw-alias-state-error-primary); }
.tvkuai-status-copy { flex: 1 1 auto; min-width: 0; }
.tvkuai-status-title { font-size: 14px; font-weight: 600; line-height: 20px; }
.tvkuai-status-hint { margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.tvkuai-refresh {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px; flex: 0 0 auto;
  box-sizing: border-box; min-width: 30px; height: 30px; margin: 0; padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; cursor: pointer;
}
@media (hover: hover) { .tvkuai-refresh:not(:disabled):hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); } }
.tvkuai-refresh:disabled { opacity: .55; cursor: default; }
.tvkuai-spinner {
  display: inline-block; box-sizing: border-box; flex: 0 0 auto; width: 14px; height: 14px;
  border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%;
  animation: tvkuai-spin .8s linear infinite;
}
@keyframes tvkuai-spin { to { transform: rotate(360deg); } }
.tvkuai-devices { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
.tvkuai-devices-heading { margin-top: 16px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.4; }
.tvkuai-device {
  display: flex; align-items: center; gap: 10px; box-sizing: border-box; width: 100%; margin: 0;
  padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: transparent; color: var(--dsw-alias-label-primary); font: inherit; text-align: left; cursor: pointer;
}
@media (hover: hover) { .tvkuai-device:hover { border-color: var(--dsw-alias-border-l2); } }
.tvkuai-device[aria-pressed='true'] { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
.tvkuai-device:disabled { cursor: default; }
.tvkuai-device-icon { display: inline-flex; flex: 0 0 auto; color: var(--dsw-alias-brand-primary); }
.tvkuai-device-copy { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; }
.tvkuai-device-name { overflow: hidden; font-size: 13px; font-weight: 600; line-height: 18px; text-overflow: ellipsis; white-space: nowrap; }
.tvkuai-device-address { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 17px; font-variant-numeric: tabular-nums; }
.tvkuai-device-online {
  display: inline-flex; align-items: center; gap: 5px; flex: 0 0 auto;
  color: var(--dsw-alias-state-success-primary); font-size: 12px; white-space: nowrap;
}
.tvkuai-device-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.tvkuai-upload { margin-top: 22px; padding-top: 20px; border-top: 1px solid var(--dsw-alias-border-l1); }
.tvkuai-section-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 20px; }
.tvkuai-description { margin: 5px 0 14px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
.tvkuai-primary {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; box-sizing: border-box;
  min-height: 40px; margin: 0; padding: 0 16px; border: 1px solid var(--dsw-alias-brand-primary);
  border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-brand-primary);
  font: inherit; font-size: 13px; font-weight: 600; line-height: 1.2; cursor: pointer;
}
@media (hover: hover) { .tvkuai-primary:not(:disabled):hover { background: var(--dsw-alias-bg-overlay); } }
.tvkuai-primary:disabled {
  border-color: var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-state-idle-primary); cursor: default;
}
.tvkuai-limit { display: flex; align-items: center; gap: 6px; margin-top: 10px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.tvkuai-transfer-card {
  display: flex; align-items: flex-start; gap: 12px; box-sizing: border-box; margin-top: 16px; padding: 14px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-2);
}
.tvkuai-transfer-card.tone-success { border-color: var(--dsw-alias-state-success-primary); }
.tvkuai-transfer-card.tone-error { border-color: var(--dsw-alias-state-error-primary); }
.tvkuai-transfer-icon {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  width: 28px; height: 28px; box-sizing: border-box; border-radius: 50%;
  border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-brand-primary);
}
.tvkuai-transfer-card.tone-success .tvkuai-transfer-icon { color: var(--dsw-alias-state-success-primary); }
.tvkuai-transfer-card.tone-error .tvkuai-transfer-icon { color: var(--dsw-alias-state-error-primary); }
.tvkuai-transfer-body { flex: 1 1 auto; min-width: 0; }
.tvkuai-transfer-title { font-size: 13px; font-weight: 600; line-height: 20px; }
.tvkuai-file-name { overflow-wrap: anywhere; }
.tvkuai-transfer-meta { margin-top: 2px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.55; }
.tvkuai-progress {
  position: relative; overflow: hidden; width: 100%; height: 6px; margin-top: 10px;
  border-radius: 999px; background: var(--dsw-alias-bg-layer-1);
}
.tvkuai-progress-fill {
  display: block; height: 100%; border-radius: inherit; background: var(--dsw-alias-brand-primary);
  transition: width .16s ease-out;
}
.tvkuai-progress-indeterminate .tvkuai-progress-fill { width: 38%; animation: tvkuai-slide 1.25s ease-in-out infinite; }
@keyframes tvkuai-slide { from { transform: translateX(-110%); } to { transform: translateX(370%); } }
.tvkuai-transfer-actions { display: flex; align-items: center; gap: 8px 10px; flex-wrap: wrap; margin-top: 9px; }
.tvkuai-transfer-status { display: flex; align-items: center; gap: 7px; flex: 1 1 auto; min-width: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 1.5; }
.tvkuai-cancel {
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto;
  box-sizing: border-box; height: 28px; margin: 0; padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 12px; line-height: 1; white-space: nowrap; cursor: pointer;
}
@media (hover: hover) { .tvkuai-cancel:hover { color: var(--dsw-alias-label-primary); } }
.tvkuai-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 4px 14px; flex-wrap: wrap;
  margin-top: 18px; color: var(--dsw-alias-label-secondary); font-size: 11.5px; line-height: 1.5;
}
@media (max-width: 440px) {
  .tvkuai-backdrop { padding: 12px; }
  .tvkuai-panel { padding: 18px; max-height: calc(100vh - 24px); }
  .tvkuai-refresh-label { display: none; }
  .tvkuai-status { gap: 10px; padding: 12px; }
  .tvkuai-primary { width: 100%; }
}
@media (prefers-reduced-motion: reduce) {
  .tvkuai-spinner { animation: none; border-style: dotted; }
  .tvkuai-progress-fill { transition: none; }
  .tvkuai-progress-indeterminate .tvkuai-progress-fill { animation: none; width: 100%; opacity: .55; }
}
`

    // ------------------------------------------------------------------ icons

    function UploadIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
      },
      h('path', { d: 'M12 16V4' }),
      h('path', { d: 'm7.5 8.5 4.5-4.5 4.5 4.5' }),
      h('path', { d: 'M5 13.5v4A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5v-4' }))
    }

    function ProjectorIcon({ size = 20 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
      },
      h('rect', { x: 2.5, y: 6.5, width: 19, height: 12.5, rx: 3 }),
      h('circle', { cx: 8.2, cy: 12.75, r: 3 }),
      h('path', { d: 'M16.8 11h1.5M16.8 15h1.5M8 22h8' }))
    }

    function RefreshIcon({ size = 14 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
      },
      h('path', { d: 'M20 7v5h-5' }),
      h('path', { d: 'M4.2 17a8.5 8.5 0 0 0 14.4-2.5M4 12.5A8.5 8.5 0 0 1 18 5' }))
    }

    function CloseIcon() {
      return h('svg', {
        width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 2, strokeLinecap: 'round', 'aria-hidden': true, focusable: 'false',
      }, h('path', { d: 'm6 6 12 12M18 6 6 18' }))
    }

    function CheckIcon({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
      }, h('path', { d: 'm5 12.5 4.5 4.5L19 7.5' }))
    }

    function AlertIcon({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 2.1, strokeLinecap: 'round', 'aria-hidden': true, focusable: 'false',
      },
      h('path', { d: 'M12 6.5v7.2' }),
      h('circle', { cx: 12, cy: 17.4, r: 1.05, fill: 'currentColor', stroke: 'none' }))
    }

    function FileIcon({ size = 15 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
      },
      h('path', { d: 'M7 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V4.5A1 1 0 0 1 7 3.5Z' }),
      h('path', { d: 'M14 3.5V8h4M9 13h6M9 17h4' }))
    }

    function Spinner() {
      return h('span', { className: 'tvkuai-spinner', 'aria-hidden': true })
    }

    // -------------------------------------------------------------- components

    /** Sidebar-footer button. In rail mode only the glyph remains. */
    function FooterTrigger(props) {
      const t = props.t
      return h(React.Fragment, null,
        h('style', { key: 'tvkuai-style' }, CSS),
        h('button', {
          type: 'button',
          className: 'tvkuai-trigger',
          title: t('trigger.title'),
          'aria-label': t('trigger.title'),
          'aria-haspopup': 'dialog',
          onClick: () => setPanelOpen(true),
        },
        h(UploadIcon, { size: 16 }),
        props.wide === true ? h('span', null, t('trigger.label')) : null))
    }

    /** Status card plus its check-again control. */
    function StatusCard({ t, scan, devices, onRefresh, busy }) {
      const detecting = scan.phase === 'idle'
      const online = !detecting && devices.length > 0
      const failed = !detecting && scan.phase === 'error'
      const noLan = !detecting && !online && !failed && scan.noLan === true
      const tone = detecting ? 'searching' : online ? 'online' : failed ? 'error' : 'offline'
      const title = detecting ? t('status.detecting')
        : online ? t('status.online')
          : failed ? t('status.error')
            : noLan ? t('status.noLan') : t('status.offline')
      const hint = detecting ? t('status.detectingHint')
        : online ? t('status.onlineHint')
          : failed ? t('status.errorHint')
            : noLan ? t('status.noLanHint') : t('status.offlineHint')
      const icon = detecting ? h(Spinner)
        : online ? h(CheckIcon)
          : failed ? h(AlertIcon) : h(ProjectorIcon, { size: 16 })
      const checking = scan.checking === true
      return h('div', { className: 'tvkuai-status tone-' + tone },
        h('span', { className: 'tvkuai-status-icon', 'aria-hidden': true }, icon),
        h('div', { className: 'tvkuai-status-copy' },
          h('div', { className: 'tvkuai-status-title', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, title),
          h('div', { className: 'tvkuai-status-hint' }, hint)),
        h('button', {
          type: 'button',
          className: 'tvkuai-refresh',
          title: t('action.refresh'),
          'aria-label': checking ? t('action.refreshing') : t('action.refresh'),
          disabled: checking || busy,
          onClick: onRefresh,
        },
        checking ? h(Spinner) : h(RefreshIcon),
        h('span', { className: 'tvkuai-refresh-label' }, checking ? t('action.refreshing') : t('action.refresh'))))
    }

    /**
     * One dialog mounted in shell.overlay. Its local state survives closing so
     * the last upload result remains visible when the panel is reopened.
     */
    function ShellPanel(props) {
      const t = props.t
      const open = usePanelOpen()
      const [devices, setDevices] = React.useState([])
      const [selectedAddress, setSelectedAddress] = React.useState(null)
      const [scan, setScan] = React.useState({ phase: 'idle', checking: false, errorCode: null, noLan: false })
      const [refreshNonce, setRefreshNonce] = React.useState(0)
      const [upload, setUpload] = React.useState({ phase: 'idle' })
      const panelRef = React.useRef(null)
      const inputRef = React.useRef(null)
      const uploadButtonRef = React.useRef(null)
      const cancelRef = React.useRef(null)
      const xhrRef = React.useRef(null)
      const wasBusyRef = React.useRef(false)
      const previousFocusRef = React.useRef(null)

      const busy = upload.phase === 'uploading' || upload.phase === 'receiving'
      const selectedDevice = devices.find(device => device.address === selectedAddress) ?? null

      // Detecting immediately when the panel opens; then once every ten seconds
      // from each check's start. A tiny AbortController survives only this effect.
      React.useEffect(() => {
        if (!open || busy) return undefined
        let disposed = false
        let timer = null
        let controller = null
        const run = async () => {
          if (disposed) return
          const started = Date.now()
          controller = new AbortController()
          setScan(previous => ({ ...previous, checking: true }))
          try {
            const response = await fetch('/tvkuai-upload/status', {
              method: 'GET', credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
            })
            let data = null
            try { data = await response.json() } catch { /* reported below */ }
            if (disposed) return
            if (!response.ok || data === null || data.ok !== true) {
              const error = new Error(data !== null && typeof data.message === 'string' ? data.message : 'HTTP ' + String(response.status))
              error.code = data !== null && typeof data.code === 'string' ? data.code : 'status-http'
              throw error
            }
            const next = Array.isArray(data.devices)
              ? data.devices.filter(device => device !== null && typeof device === 'object'
                && typeof device.address === 'string' && device.address !== '')
              : []
            setDevices(next)
            setSelectedAddress(previous => next.some(device => device.address === previous)
              ? previous : (next.length > 0 ? next[0].address : null))
            setScan({ phase: 'ready', checking: false, errorCode: null, noLan: data.noPrivateLan === true })
          } catch (error) {
            if (disposed || error?.name === 'AbortError') return
            console.error('[tvkuai-upload] projector check failed', error)
            setDevices([])
            setSelectedAddress(null)
            setScan({
              phase: 'error', checking: false, noLan: false,
              errorCode: typeof error?.code === 'string' ? error.code : 'status-unreachable',
            })
          } finally {
            if (!disposed) {
              setScan(previous => ({ ...previous, checking: false }))
              timer = window.setTimeout(run, Math.max(1000, POLL_INTERVAL_MS - (Date.now() - started)))
            }
          }
        }
        void run()
        return () => {
          disposed = true
          if (controller !== null) controller.abort()
          if (timer !== null) window.clearTimeout(timer)
        }
      }, [open, busy, refreshNonce])

      // Restore focus to the sidebar button when the dialog closes.
      React.useEffect(() => {
        if (!open) return undefined
        previousFocusRef.current = document.activeElement
        const frame = window.requestAnimationFrame(() => { panelRef.current?.focus() })
        return () => {
          window.cancelAnimationFrame(frame)
          const previous = previousFocusRef.current
          if (previous !== null && previous !== undefined && previous.isConnected === true) previous.focus?.()
        }
      }, [open])

      // A file selection disables the button that opened the picker. Move
      // keyboard focus to Cancel during transfer, then to the next action when
      // the transfer settles, so focus never falls out into the background.
      React.useEffect(() => {
        if (!open) return undefined
        if (busy) {
          wasBusyRef.current = true
          const frame = window.requestAnimationFrame(() => { cancelRef.current?.focus() })
          return () => { window.cancelAnimationFrame(frame) }
        }
        if (wasBusyRef.current) {
          wasBusyRef.current = false
          const button = uploadButtonRef.current
          if (button !== null && button.disabled !== true) button.focus()
          else panelRef.current?.focus()
        }
        return undefined
      }, [busy, open])

      // Escape, Tab trapping, and aborting an in-flight request on unload.
      React.useEffect(() => {
        if (!open) return undefined
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (!busy) setPanelOpen(false)
            return
          }
          if (event.key !== 'Tab') return
          const root = panelRef.current
          if (root === null) return
          const focusable = [...root.querySelectorAll('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')]
            .filter(element => element.offsetParent !== null)
          if (focusable.length === 0) {
            event.preventDefault()
            root.focus()
            return
          }
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          const active = document.activeElement
          if (!root.contains(active)) {
            event.preventDefault()
            ;(event.shiftKey ? last : first).focus()
          } else if (event.shiftKey && (active === first || active === root)) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && active === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => { document.removeEventListener('keydown', onKeyDown, true) }
      }, [open, busy])

      React.useEffect(() => () => {
        const xhr = xhrRef.current
        xhrRef.current = null
        if (xhr !== null) {
          xhr.onload = null
          xhr.onerror = null
          xhr.ontimeout = null
          xhr.onabort = null
          xhr.abort()
        }
      }, [])

      const refreshNow = () => {
        if (busy || scan.checking) return
        setScan(previous => ({ ...previous, phase: 'idle', errorCode: null }))
        setRefreshNonce(value => value + 1)
      }

      const finishInput = () => {
        if (inputRef.current !== null) inputRef.current.value = ''
      }

      /** An interrupted transfer may mean the receiver went away; check again now. */
      const invalidateReceiver = (code) => {
        if (!['projector-offline', 'upload-timeout', 'upload-interrupted'].includes(code)) return
        setDevices([])
        setSelectedAddress(null)
        setScan(previous => ({ ...previous, phase: 'idle', errorCode: null, noLan: false }))
      }

      const cancelTransfer = () => {
        const xhr = xhrRef.current
        if (xhr === null) return
        xhrRef.current = null
        xhr.upload.onprogress = null
        xhr.upload.onload = null
        xhr.onload = null
        xhr.onerror = null
        xhr.ontimeout = null
        xhr.onabort = null
        try { xhr.abort() } catch { /* the request may already have finished */ }
        setUpload(previous => ({ phase: 'cancelled', fileName: previous.fileName, size: previous.size }))
      }

      const startUpload = (file) => {
        if (busy) return
        if (!isApkName(file.name)) {
          setUpload({ phase: 'error', fileName: file.name, size: file.size, errorCode: 'not-apk' })
          return
        }
        if (file.size <= 0) {
          setUpload({ phase: 'error', fileName: file.name, size: file.size, errorCode: 'empty-file' })
          return
        }
        if (file.size > MAX_APK_BYTES) {
          setUpload({ phase: 'error', fileName: file.name, size: file.size, errorCode: 'too-large' })
          return
        }
        if (selectedDevice === null) {
          setUpload({ phase: 'error', fileName: file.name, size: file.size, errorCode: 'projector-offline' })
          return
        }
        const target = selectedDevice.address
        const xhr = new XMLHttpRequest()
        xhrRef.current = xhr
        xhr.open('POST', '/tvkuai-upload/upload?address=' + encodeURIComponent(target), true)
        xhr.setRequestHeader('Content-Type', 'application/octet-stream')
        xhr.setRequestHeader('X-TVKuai-File-Name', encodeURIComponent(file.name))
        // The Desktop shell forwards this request through a streaming fetch
        // bridge that drops Content-Length; the Host needs the exact APK size
        // to build the receiver's multipart request.
        xhr.setRequestHeader('X-TVKuai-File-Size', String(file.size))
        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable) return
          const percent = Math.max(0, Math.min(100, Math.round(event.loaded / Math.max(1, event.total) * 100)))
          setUpload(previous => previous.phase === 'uploading'
            ? { ...previous, loaded: event.loaded, total: event.total, percent } : previous)
        }
        xhr.upload.onload = () => {
          setUpload(previous => previous.phase === 'uploading'
            ? { ...previous, phase: 'receiving', loaded: file.size, percent: 100 } : previous)
        }
        xhr.onload = () => {
          xhrRef.current = null
          let data = null
          try { data = JSON.parse(xhr.responseText) } catch { /* handled as generic failure */ }
          if (xhr.status >= 200 && xhr.status < 300 && data !== null && data.ok === true) {
            setUpload({
              phase: 'success',
              fileName: typeof data.fileName === 'string' ? data.fileName : file.name,
              size: Number.isFinite(data.bytes) ? data.bytes : file.size,
              durationMs: Number.isFinite(data.durationMs) ? data.durationMs : 0,
              address: typeof data.address === 'string' ? data.address : target,
            })
          } else {
            const code = data !== null && typeof data.code === 'string'
              ? data.code
              : xhr.status === 401 || xhr.status === 403 ? 'unauthorized'
                : xhr.status >= 500 ? 'server-error' : 'unknown'
            invalidateReceiver(code)
            setUpload({
              phase: 'error', fileName: file.name, size: file.size,
              errorCode: code,
              detail: data !== null && typeof data.message === 'string' ? data.message : '',
              status: xhr.status,
            })
          }
        }
        xhr.onerror = () => {
          xhrRef.current = null
          invalidateReceiver('upload-interrupted')
          setUpload({ phase: 'error', fileName: file.name, size: file.size, errorCode: 'network-error' })
        }
        xhr.ontimeout = () => {
          xhrRef.current = null
          invalidateReceiver('upload-timeout')
          setUpload({ phase: 'error', fileName: file.name, size: file.size, errorCode: 'upload-timeout' })
        }
        xhr.onabort = () => {
          xhrRef.current = null
          invalidateReceiver('upload-interrupted')
          setUpload({ phase: 'error', fileName: file.name, size: file.size, errorCode: 'upload-interrupted' })
        }
        setUpload({ phase: 'uploading', fileName: file.name, size: file.size, loaded: 0, total: file.size, percent: 0, target })
        xhr.send(file)
      }

      if (!open) return null

      const close = () => { if (!busy) setPanelOpen(false) }
      const statusCard = h(StatusCard, { t, scan, devices, onRefresh: refreshNow, busy })

      let devicesBlock = null
      if (devices.length > 0) {
        devicesBlock = h(React.Fragment, null,
          h('div', { className: 'tvkuai-devices-heading' },
            devices.length === 1 ? t('device.headingOne') : t('device.heading', { count: String(devices.length) })),
          h('div', { className: 'tvkuai-devices', role: 'group', 'aria-label': t('device.headingOne') },
            devices.map(device => h('button', {
              key: device.address,
              type: 'button',
              className: 'tvkuai-device',
              'aria-pressed': device.address === selectedAddress ? 'true' : 'false',
              title: device.address + ':' + String(device.port ?? 1111),
              disabled: busy,
              onClick: () => { setSelectedAddress(device.address) },
            },
            h('span', { className: 'tvkuai-device-icon', 'aria-hidden': true }, h(ProjectorIcon, { size: 22 })),
            h('span', { className: 'tvkuai-device-copy' },
              h('span', { className: 'tvkuai-device-name' }, deviceName(t, device)),
              h('span', { className: 'tvkuai-device-address' }, device.address + ':' + String(device.port ?? 1111))),
            h('span', { className: 'tvkuai-device-online' },
              h('span', { className: 'tvkuai-device-dot', 'aria-hidden': true }), t('device.online'))))))
      }

      const targetDescription = selectedDevice !== null
        ? t('upload.target', { name: deviceName(t, selectedDevice), address: selectedDevice.address })
        : t('upload.explainer')

      const uploadButtonLabel = busy ? t('upload.uploading')
        : upload.phase === 'success' ? t('upload.chooseAgain')
          : upload.phase === 'error' || upload.phase === 'cancelled' ? t('upload.chooseRetry')
            : t('upload.choose')

      const uploadControls = h('div', { className: 'tvkuai-upload' },
        h('h3', { className: 'tvkuai-section-title' }, t('upload.heading')),
        h('p', { className: 'tvkuai-description' }, targetDescription),
        h('input', {
          ref: inputRef, type: 'file', accept: '.apk,application/vnd.android.package-archive',
          style: { display: 'none' }, tabIndex: -1, 'aria-hidden': true,
          onChange: (event) => {
            const file = event.target.files !== null && event.target.files.length > 0 ? event.target.files[0] : null
            finishInput()
            if (file !== null) startUpload(file)
          },
        }),
        h('button', {
          ref: uploadButtonRef, type: 'button', className: 'tvkuai-primary',
          disabled: selectedDevice === null || busy,
          title: selectedDevice === null ? t('upload.whileOffline') : t('upload.limit'),
          onClick: () => { if (!busy && selectedDevice !== null) inputRef.current?.click() },
        }, busy ? h(Spinner) : h(UploadIcon, { size: 17 }), uploadButtonLabel),
        h('div', { className: 'tvkuai-limit' },
          selectedDevice === null && !busy ? t('upload.whileOffline') : t('upload.limit')))

      let transferBlock = null
      if (busy) {
        const percent = Math.max(0, Math.min(100, Number.isFinite(upload.percent) ? upload.percent : 0))
        const receiving = upload.phase === 'receiving'
        const announcement = receiving
          ? t('upload.receiving')
          : t('upload.announceUploading', { name: upload.fileName })
        transferBlock = h('div', { className: 'tvkuai-transfer-card' },
          h('span', { className: 'tvkuai-transfer-icon', 'aria-hidden': true }, h(FileIcon)),
          h('div', { className: 'tvkuai-transfer-body' },
            h('span', { className: 'tvkuai-sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, announcement),
            h('div', { className: 'tvkuai-transfer-title tvkuai-file-name', title: upload.fileName }, upload.fileName),
            h('div', { className: 'tvkuai-transfer-meta' }, formatBytes(upload.size)),
            h('div', {
              className: 'tvkuai-progress' + (receiving ? ' tvkuai-progress-indeterminate' : ''),
              role: 'progressbar', 'aria-label': t('upload.progressLabel', { name: upload.fileName }),
              'aria-valuemin': 0, 'aria-valuemax': 100,
              'aria-valuetext': receiving ? t('upload.receiving') : t('upload.transferring', { percent: String(percent) }),
              ...(receiving ? {} : { 'aria-valuenow': percent }),
            }, h('span', { className: 'tvkuai-progress-fill', style: receiving ? undefined : { width: percent + '%' } })),
            h('div', { className: 'tvkuai-transfer-actions' },
              h('div', { className: 'tvkuai-transfer-status' },
                h(Spinner),
                h('span', null, receiving ? t('upload.receiving') : t('upload.transferring', { percent: String(percent) }))),
              h('button', { ref: cancelRef, type: 'button', className: 'tvkuai-cancel', onClick: cancelTransfer }, t('upload.cancel'))),
            receiving ? h('div', { className: 'tvkuai-transfer-meta' }, t('upload.receivingNote')) : null))
      } else if (upload.phase === 'success') {
        transferBlock = h('div', { className: 'tvkuai-transfer-card tone-success', role: 'status', 'aria-live': 'polite' },
          h('span', { className: 'tvkuai-transfer-icon', 'aria-hidden': true }, h(CheckIcon)),
          h('div', { className: 'tvkuai-transfer-body' },
            h('div', { className: 'tvkuai-transfer-title' }, t('upload.successTitle')),
            h('div', { className: 'tvkuai-transfer-meta tvkuai-file-name' },
              t('upload.successDetail', { name: upload.fileName })),
            h('div', { className: 'tvkuai-transfer-meta' },
              t('upload.successMeta', { size: formatBytes(upload.size), seconds: String(Math.max(0.1, (upload.durationMs || 0) / 1000).toFixed(1)) })),
            h('div', { className: 'tvkuai-transfer-meta' }, t('upload.successHint'))))
      } else if (upload.phase === 'error') {
        transferBlock = h('div', { className: 'tvkuai-transfer-card tone-error', role: 'alert' },
          h('span', { className: 'tvkuai-transfer-icon', 'aria-hidden': true }, h(AlertIcon)),
          h('div', { className: 'tvkuai-transfer-body' },
            h('div', { className: 'tvkuai-transfer-title' }, t('upload.failedTitle')),
            h('div', { className: 'tvkuai-transfer-meta tvkuai-file-name' }, upload.fileName),
            h('div', { className: 'tvkuai-transfer-meta' }, h('strong', null, uploadErrorText(t, upload))),
            h('div', { className: 'tvkuai-transfer-meta' }, t('upload.failedHint'))))
      } else if (upload.phase === 'cancelled') {
        transferBlock = h('div', { className: 'tvkuai-transfer-card', role: 'status', 'aria-live': 'polite' },
          h('span', { className: 'tvkuai-transfer-icon', 'aria-hidden': true }, h(FileIcon)),
          h('div', { className: 'tvkuai-transfer-body' },
            h('div', { className: 'tvkuai-transfer-title' }, t('upload.cancelledTitle')),
            h('div', { className: 'tvkuai-transfer-meta tvkuai-file-name' }, upload.fileName),
            h('div', { className: 'tvkuai-transfer-meta' }, t('upload.cancelledHint'))))
      }

      return h('div', {
        className: 'tvkuai-backdrop', onMouseDown: (event) => { if (event.target === event.currentTarget) close() },
      },
      h('style', { key: 'tvkuai-style' }, CSS),
      h('div', {
        ref: panelRef,
        className: 'tvkuai-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tvkuai-panel-title',
        tabIndex: -1, 'data-tvkuai-panel': '',
      },
      h('div', { className: 'tvkuai-header' },
        h('span', { className: 'tvkuai-mark', 'aria-hidden': true }, h(ProjectorIcon, { size: 24 })),
        h('div', { style: { flex: '1 1 auto', minWidth: 0 } },
          h('h2', { className: 'tvkuai-title', id: 'tvkuai-panel-title' }, t('panel.title')),
          h('p', { className: 'tvkuai-subtitle' }, t('panel.subtitle'))),
        h('button', {
          type: 'button', className: 'tvkuai-close', 'aria-label': t('panel.close'), title: t('panel.close'),
          disabled: busy, onClick: close,
        }, h(CloseIcon))),
      statusCard,
      devicesBlock,
      uploadControls,
      transferBlock,
      h('div', { className: 'tvkuai-foot' },
        h('span', null, t('footer.direct')),
        h('span', null, t('status.auto')))))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'tvkuai-upload: dictionaries')
        ctx.effect(() => ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: '@local/dsh-tvkuai-upload',
          order: 20,
          locale: NS,
        }, FooterTrigger)), 'tvkuai-upload: sidebar action')
        ctx.effect(() => ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: '@local/dsh-tvkuai-upload/panel',
          order: 100,
          locale: NS,
        }, ShellPanel)), 'tvkuai-upload: dialog')
      },
      /** Internal helpers exercised by this package's own checks. */
      __test: { formatBytes, isApkName, dictionaries: { zh: ZH, en: EN } },
    }
  },
})
