import {
  adminConfigSchema,
  DEFAULT_ADMIN_CONFIG,
} from '@/lib/admin-config'
import {
  readSiteAdminConfig,
  writeSiteAdminConfig,
} from '@/lib/admin-config.server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status })
}

export async function GET() {
  try {
    const config = await readSiteAdminConfig()
    return Response.json(config)
  } catch {
    return Response.json(DEFAULT_ADMIN_CONFIG)
  }
}

export async function PUT(req: Request) {
  const body = await req.json().catch(() => null)
  const parsed = adminConfigSchema.safeParse(body)

  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? '管理员配置不合法')
  }

  try {
    const config = await writeSiteAdminConfig(parsed.data)
    return Response.json(config)
  } catch (error) {
    const message =
      error instanceof Error ? error.message : '管理员配置保存失败，请稍后重试'
    return jsonError(message, 500)
  }
}
