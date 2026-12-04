import { BACKUP_MAX_BYTES } from '../../shared/limits'
interface RestoreTask { id: string; state: 'ready' | 'running' | 'completed' | 'failed'; stage: string; processed: number; total: number; error: string }

export function useRestore() {
  const q = useQiye(), backupCounts = ref<any>(null), restoreConfirmed = ref(false), previewId = ref('')
  const restoreStage = ref(''), restoreError = ref(''), restoreBusy = ref(false), restoreReadProgress = ref(0), restoreFilename = ref('')
  const task = ref<RestoreTask | null>(null), reading = ref(false)
  let worker: Worker | undefined, timer: ReturnType<typeof setTimeout> | undefined, disposed = false
  const progress = computed(() => reading.value ? restoreReadProgress.value : task.value?.total ? Math.round(task.value.processed / task.value.total * 100) : 100)
  const indeterminate = computed(() => !reading.value && !task.value?.total)
  async function poll() {
    clearTimeout(timer)
    try {
      const result = await q.api<{ task: RestoreTask | null }>('restore/status')
      if (disposed) return
      const wasRunning=task.value?.state==='running'
      task.value = result.task
      if (!result.task || result.task.state === 'ready') return
      restoreStage.value = result.task.stage; restoreError.value = result.task.error
      restoreBusy.value = result.task.state === 'running'
      if (restoreBusy.value) timer = setTimeout(poll, 700)
      else if (result.task.state === 'completed' && wasRunning) {
        backupCounts.value = null; restoreConfirmed.value = false
        await q.bootstrap(); await navigateTo('/login'); ElMessage.success(result.task.stage)
      }
    } catch (e) {
      if (disposed) return
      restoreError.value = '暂时无法获取进度，正在重试：' + q.error(e)
      timer = setTimeout(poll, 2000)
    }
  }
  async function chooseBackup(event: Event) {
    const input = event.target as HTMLInputElement, file = input.files?.[0]
    if (!file || restoreBusy.value) return
    backupCounts.value = null; restoreConfirmed.value = false; previewId.value = ''; task.value = null
    restoreError.value = ''; restoreFilename.value = file.name; restoreStage.value = ''
    if (file.size > BACKUP_MAX_BYTES) { restoreError.value = '备份不能超过64MB，请清理后重新导出'; input.value = ''; return }
    restoreBusy.value = true; reading.value = true; restoreReadProgress.value = 0; restoreStage.value = '正在读取备份文件'
    try {
      const text = await new Promise<string>((resolve, reject) => {
        worker = new Worker(new URL('../workers/backup.worker.ts', import.meta.url), { type: 'module' })
        worker.onerror = () => reject(new Error('文件解析失败，请重新选择'))
        worker.onmessage = e => {
          if (e.data.error) reject(new Error(e.data.error))
          else if (typeof e.data.text === 'string') resolve(e.data.text)
          else { reading.value = e.data.stage === 'reading'; restoreReadProgress.value = e.data.progress; restoreStage.value = reading.value ? '正在读取备份文件' : '正在解析备份内容' }
        }
        worker.postMessage(file)
      })
      worker?.terminate(); worker = undefined; reading.value = false
      restoreStage.value = '正在上传并完整校验备份，请稍候'
      const preview = await $fetch<{ id: string; counts: Record<string, number> }>('/api/admin/restore/preview', { method: 'POST', body: text, headers: { 'content-type': 'application/json' } })
      if (disposed) return
      previewId.value = preview.id; backupCounts.value = preview
      restoreStage.value = '校验完成，尚未恢复。请查看影响范围，点击“确定恢复”后执行'
    } catch (e) { restoreStage.value = ''; restoreError.value = q.error(e) }
    finally { worker?.terminate(); worker = undefined; restoreBusy.value = false; reading.value = false; input.value = '' }
  }
  async function restore() {
    if (!restoreConfirmed.value || !previewId.value || restoreBusy.value) return
    restoreBusy.value = true
    try {
      await ElMessageBox.confirm('将覆盖全部数据并退出所有登录，继续？', '恢复备份', { type: 'warning', confirmButtonText: '确定恢复', cancelButtonText: '取消' })
      restoreError.value = ''; restoreStage.value = '正在提交恢复任务'
      task.value = await q.api<RestoreTask>('admin/restore/start', { id: previewId.value })
      await poll()
    } catch (e) {
      restoreBusy.value = false
      if(e!=='cancel'&&e!=='close'){
        restoreError.value=q.error(e)
        // A lost start response does not mean the server rejected the task.
        try{const result=await q.api<{task:RestoreTask|null}>('restore/status');if(result.task?.state==='running'){task.value=result.task;restoreBusy.value=true;await poll()}}catch{}
      }
    }
  }
  onMounted(poll)
  onBeforeUnmount(() => { disposed = true; worker?.terminate(); clearTimeout(timer) })
  onBeforeRouteLeave(async () => {
    if (!restoreBusy.value || task.value?.state === 'running') return true
    try { await ElMessageBox.confirm('文件正在处理，离开将取消本次上传。', '处理中', { type: 'warning' }); return true } catch { return false }
  })
  return { backupCounts, restoreConfirmed, restoreStage, restoreError, restoreBusy, restoreFilename, progress, indeterminate, chooseBackup, restore }
}
