import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const DEFAULT_PORT = Number(process.env.PORT || '3000')
const PROJECT_ROOT = process.cwd()
const NEXT_BIN = path.join(
  PROJECT_ROOT,
  'node_modules',
  'next',
  'dist',
  'bin',
  'next',
)
const NEXT_LOCK_PATH = path.join(PROJECT_ROOT, '.next', 'dev', 'lock')

function listListeningPids(port) {
  const result = spawnSync(
    'lsof',
    ['-nP', '-tiTCP:' + String(port), '-sTCP:LISTEN'],
    { encoding: 'utf8' },
  )

  if (result.status !== 0 && result.status !== 1) {
    throw new Error(result.stderr.trim() || '读取端口占用失败')
  }

  return result.stdout
    .split('\n')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0)
}

function killPid(pid) {
  try {
    process.kill(pid, 'SIGTERM')
    return true
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ESRCH') {
      return false
    }

    throw error
  }
}

async function waitForPortRelease(port, timeoutMs) {
  const startedAt = Date.now()

  while (Date.now() - startedAt < timeoutMs) {
    if (listListeningPids(port).length === 0) {
      return true
    }

    await new Promise((resolve) => setTimeout(resolve, 200))
  }

  return listListeningPids(port).length === 0
}

async function ensurePortAvailable(port) {
  const occupiedPids = listListeningPids(port)

  if (occupiedPids.length === 0) {
    return
  }

  console.log(
    `[dev] 检测到端口 ${port} 被进程 ${occupiedPids.join(', ')} 占用，准备回收旧实例...`,
  )

  for (const pid of occupiedPids) {
    killPid(pid)
  }

  const released = await waitForPortRelease(port, 5000)

  if (!released) {
    const pendingPids = listListeningPids(port)
    throw new Error(
      `端口 ${port} 仍被进程 ${pendingPids.join(', ')} 占用，无法启动新的开发服务`,
    )
  }
}

function clearStaleNextLock() {
  if (!existsSync(NEXT_LOCK_PATH)) {
    return
  }

  rmSync(NEXT_LOCK_PATH, { force: true })
  console.log('[dev] 已清理残留的 Next 开发锁文件')
}

async function main() {
  await ensurePortAvailable(DEFAULT_PORT)
  clearStaleNextLock()

  const child = spawn(
    process.execPath,
    [NEXT_BIN, 'dev', '--webpack', '--port', String(DEFAULT_PORT)],
    {
      stdio: 'inherit',
      env: process.env,
    },
  )

  const forwardSignal = (signal) => {
    if (!child.killed) {
      child.kill(signal)
    }
  }

  process.on('SIGINT', forwardSignal)
  process.on('SIGTERM', forwardSignal)

  child.on('exit', (code, signal) => {
    process.off('SIGINT', forwardSignal)
    process.off('SIGTERM', forwardSignal)

    if (signal) {
      process.kill(process.pid, signal)
      return
    }

    process.exit(code ?? 0)
  })
}

main().catch((error) => {
  console.error(`[dev] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
