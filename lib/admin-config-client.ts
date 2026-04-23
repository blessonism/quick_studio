import {
  ADMIN_CONFIG_API_PATH,
  parseAdminConfig,
  type AdminConfig,
} from '@/lib/admin-config'

function extractErrorMessage(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== 'object') return fallback

  if ('error' in payload && typeof payload.error === 'string') {
    return payload.error
  }

  if ('message' in payload && typeof payload.message === 'string') {
    return payload.message
  }

  return fallback
}

export async function fetchSiteAdminConfig(signal?: AbortSignal) {
  const response = await fetch(ADMIN_CONFIG_API_PATH, {
    cache: 'no-store',
    signal,
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(
      extractErrorMessage(payload, `管理员配置获取失败（${response.status}）`),
    )
  }

  return parseAdminConfig(payload)
}

export async function saveSiteAdminConfig(
  config: AdminConfig,
  signal?: AbortSignal,
) {
  const response = await fetch(ADMIN_CONFIG_API_PATH, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    signal,
    body: JSON.stringify(config),
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(
      extractErrorMessage(payload, `管理员配置保存失败（${response.status}）`),
    )
  }

  return parseAdminConfig(payload)
}
