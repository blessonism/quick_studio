import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import {
  DEFAULT_ADMIN_CONFIG,
  parseAdminConfig,
  type AdminConfig,
} from '@/lib/admin-config'

const ADMIN_CONFIG_DIR = path.join(process.cwd(), '.data')
const ADMIN_CONFIG_FILE = path.join(ADMIN_CONFIG_DIR, 'admin-config.json')

export async function readSiteAdminConfig(): Promise<AdminConfig> {
  try {
    const raw = await readFile(ADMIN_CONFIG_FILE, 'utf8')
    return parseAdminConfig(JSON.parse(raw))
  } catch {
    return DEFAULT_ADMIN_CONFIG
  }
}

export async function writeSiteAdminConfig(
  config: AdminConfig,
): Promise<AdminConfig> {
  await mkdir(ADMIN_CONFIG_DIR, { recursive: true })
  await writeFile(ADMIN_CONFIG_FILE, JSON.stringify(config, null, 2), 'utf8')
  return config
}
