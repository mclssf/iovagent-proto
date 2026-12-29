import { onActivated, onUnmounted, ref, shallowRef, watch } from 'vue'
import { BossError } from './api'
import { bossUser, loadDashboard } from './session'
import type { Dashboard, DashboardQuery } from './types'

export function useDashboard() {
  const dashboard = shallowRef<Dashboard>()
  const query = shallowRef<DashboardQuery>({})
  const loading = ref(false)
  const error = ref('')
  let sequence = 0

  async function load(next = query.value) {
    const revision = ++sequence
    loading.value = true
    error.value = ''
    dashboard.value = undefined
    query.value = next
    try {
      const result = await loadDashboard(next)
      if (revision === sequence) dashboard.value = result
    } catch (e) {
      if (revision !== sequence) return
      if (e instanceof BossError && e.status === 404 && next.projectId != null) {
        query.value = { ...next, projectId: undefined }
      }
      error.value = e instanceof Error ? e.message : '加载失败，请重试'
    } finally {
      if (revision === sequence) loading.value = false
    }
  }

  watch(bossUser, user => {
    if (!user) dashboard.value = undefined
  }, { flush: 'sync' })
  onActivated(() => {
    if (!dashboard.value && !loading.value && !error.value) void load()
  })
  onUnmounted(() => { sequence++ })
  void load()
  return { dashboard, query, loading, error, load, user: bossUser }
}
