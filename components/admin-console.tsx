'use client'

import Link from 'next/link'
import {
  ArrowLeft,
  Loader2,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

import {
  ADMIN_FEATURE_OPTIONS,
  ADMIN_FIELD_OPTIONS,
  DEFAULT_ADMIN_CONFIG,
  MAX_EXAMPLE_PROMPT_COUNT,
  getEnabledProtocols,
  parseAdminConfig,
  type AdminConfig,
  type AdminFeatureKey,
  type AdminFieldKey,
} from '@/lib/admin-config'
import {
  fetchSiteAdminConfig,
  saveSiteAdminConfig,
} from '@/lib/admin-config-client'
import {
  ASPECT_RATIO_OPTIONS,
  BUILTIN_EXAMPLE_PROMPTS,
  EDIT_FILE_FIELD_OPTIONS,
  IMAGE_MODE_OPTIONS,
  IMAGE_COUNT_OPTIONS,
  IMAGE_QUALITY_OPTIONS,
  IMAGE_RESPONSE_FORMAT_OPTIONS,
  PROTOCOL_OPTIONS,
  RESOLUTION_OPTIONS,
  getProtocolPreset,
  type ProviderProtocol,
} from '@/lib/image-generation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

type SaveStatus = 'loading' | 'saving' | 'saved' | 'error'
const LEGACY_ADMIN_CONFIG_STORAGE_KEY = 'quick-studio.admin-config.v1'

function readLegacyStoredAdminConfig() {
  if (typeof window === 'undefined') return null

  const raw = window.localStorage.getItem(LEGACY_ADMIN_CONFIG_STORAGE_KEY)
  if (!raw) return null

  try {
    return parseAdminConfig(JSON.parse(raw))
  } catch {
    return null
  }
}

function getStatusLabel(status: SaveStatus) {
  switch (status) {
    case 'loading':
      return '读取中'
    case 'saving':
      return '保存中'
    case 'error':
      return '保存失败'
    default:
      return '已保存'
  }
}

function getOptionLabel<T extends { value: string; label: string }>(
  options: readonly T[],
  value: string,
) {
  return options.find((item) => item.value === value)?.label ?? value
}

function maskApiKey(value: string) {
  const normalized = value.trim()
  if (!normalized) return '未设置'
  if (normalized.length <= 8) return '已设置'
  return `${normalized.slice(0, 4)}••••${normalized.slice(-4)}`
}

function serializeExamplePrompts(prompts: string[]) {
  return prompts.join('\n\n')
}

function getEffectiveExamplePrompts(prompts: string[]) {
  return prompts.length > 0 ? prompts : [...BUILTIN_EXAMPLE_PROMPTS]
}

function parseExamplePromptsInput(value: string) {
  return value
    .split(/\n\s*\n/g)
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, MAX_EXAMPLE_PROMPT_COUNT)
}

export function AdminConsole() {
  const [config, setConfig] = useState<AdminConfig>(DEFAULT_ADMIN_CONFIG)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('loading')
  const [isReady, setIsReady] = useState(false)
  const isMountedRef = useRef(true)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve())
  const lastSyncedConfigRef = useRef(JSON.stringify(DEFAULT_ADMIN_CONFIG))

  useEffect(() => {
    return () => {
      isMountedRef.current = false
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    async function loadConfig() {
      setSaveStatus('loading')

      try {
        const nextConfig = await fetchSiteAdminConfig()
        if (cancelled) return

        const legacyConfig = readLegacyStoredAdminConfig()
        const defaultSerialized = JSON.stringify(DEFAULT_ADMIN_CONFIG)
        const serverSerialized = JSON.stringify(nextConfig)
        const legacySerialized = legacyConfig
          ? JSON.stringify(legacyConfig)
          : defaultSerialized

        lastSyncedConfigRef.current = serverSerialized

        if (
          legacyConfig &&
          serverSerialized === defaultSerialized &&
          legacySerialized !== defaultSerialized
        ) {
          setConfig(legacyConfig)
          setSaveStatus('saving')
          toast.success('已迁移旧管理员配置到站点级存储')
        } else {
          setConfig(nextConfig)
          setSaveStatus('saved')
        }
      } catch (error) {
        if (cancelled) return

        lastSyncedConfigRef.current = JSON.stringify(DEFAULT_ADMIN_CONFIG)
        setConfig(DEFAULT_ADMIN_CONFIG)
        setSaveStatus('error')
        toast.error(
          error instanceof Error
            ? error.message
            : '管理员配置读取失败，已使用默认值',
        )
      } finally {
        if (!cancelled) {
          setIsReady(true)
        }
      }
    }

    void loadConfig()

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!isReady) return

    const serializedConfig = JSON.stringify(config)
    if (serializedConfig === lastSyncedConfigRef.current) return

    setSaveStatus('saving')
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current)
    }

    saveTimerRef.current = setTimeout(() => {
      const nextConfig = config
      const nextSerialized = serializedConfig

      saveQueueRef.current = saveQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const savedConfig = await saveSiteAdminConfig(nextConfig)
          lastSyncedConfigRef.current = JSON.stringify(savedConfig)
          window.localStorage.removeItem(LEGACY_ADMIN_CONFIG_STORAGE_KEY)

          if (!isMountedRef.current) return
          setSaveStatus('saved')

          if (JSON.stringify(savedConfig) !== nextSerialized) {
            setConfig(savedConfig)
          }
        })
        .catch((error) => {
          if (!isMountedRef.current) return

          setSaveStatus('error')
          toast.error(
            error instanceof Error
              ? error.message
              : '管理员配置保存失败，请稍后重试',
          )
        })
    }, 360)

    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
      }
    }
  }, [config, isReady])

  const updateField = useCallback(
    (
      key: AdminFieldKey,
      property: 'visible' | 'enabled',
      value: boolean,
    ) => {
      setConfig((current) => ({
        ...current,
        fields: {
          ...current.fields,
          [key]: {
            ...current.fields[key],
            [property]: value,
          },
        },
      }))
    },
    [],
  )

  const updateFeature = useCallback((key: AdminFeatureKey, value: boolean) => {
    setConfig((current) => ({
      ...current,
      features: {
        ...current.features,
        [key]: value,
      },
    }))
  }, [])

  const updateProtocol = useCallback(
    (protocol: ProviderProtocol, value: boolean) => {
      setConfig((current) => {
        const nextProtocols = {
          ...current.protocols,
          [protocol]: value,
        }

        if (!nextProtocols.openai && !nextProtocols.gemini) {
          toast.error('至少保留一个协议')
          return current
        }

        const nextAllowed = getEnabledProtocols({
          ...current,
          protocols: nextProtocols,
        })

        return {
          ...current,
          protocols: nextProtocols,
          defaults: {
            ...current.defaults,
            protocol: nextAllowed.includes(current.defaults.protocol)
              ? current.defaults.protocol
              : nextAllowed[0],
          },
        }
      })
    },
    [],
  )

  const updateDefault = useCallback(
    <K extends keyof AdminConfig['defaults']>(
      key: K,
      value: AdminConfig['defaults'][K],
    ) => {
      setConfig((current) => {
        if (
          key === 'mode' &&
          value === 'edit' &&
          current.defaults.protocol !== 'openai'
        ) {
          toast.error('参考图编辑默认模式仅支持 OpenAI 协议')
          return current
        }

        const nextDefaults = {
          ...current.defaults,
          [key]: value,
        }

        if (key === 'protocol' && value === 'gemini' && nextDefaults.mode === 'edit') {
          nextDefaults.mode = 'generate'
        }

        return {
          ...current,
          defaults: nextDefaults,
        }
      })
    },
    [],
  )

  const resetConfig = useCallback(() => {
    setConfig(DEFAULT_ADMIN_CONFIG)
    toast.success('管理员配置已恢复默认')
  }, [])

  const enabledProtocols = getEnabledProtocols(config)
  const defaultProtocolOption =
    PROTOCOL_OPTIONS.find((item) => item.value === config.defaults.protocol) ??
    PROTOCOL_OPTIONS[0]
  const protocolPreset = getProtocolPreset(config.defaults.protocol)
  const effectiveBaseUrl =
    config.defaults.baseUrl.trim() || protocolPreset.defaultBaseUrl
  const effectiveModel =
    config.defaults.model.trim() || protocolPreset.defaultModel
  const effectivePrompt = config.defaults.prompt.trim()
  const effectiveExamplePrompts = getEffectiveExamplePrompts(
    config.defaults.examplePrompts,
  )
  const examplePromptsText = serializeExamplePrompts(effectiveExamplePrompts)
  const examplePromptCount = effectiveExamplePrompts.length
  const effectiveMode = getOptionLabel(IMAGE_MODE_OPTIONS, config.defaults.mode)
  const effectiveQuality = getOptionLabel(
    IMAGE_QUALITY_OPTIONS,
    config.defaults.quality,
  )
  const effectiveResponseFormat = getOptionLabel(
    IMAGE_RESPONSE_FORMAT_OPTIONS,
    config.defaults.responseFormat,
  )
  const effectiveEditFieldName = getOptionLabel(
    EDIT_FILE_FIELD_OPTIONS,
    config.defaults.editFieldName,
  )

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-background">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: `
            radial-gradient(circle at top, rgba(255, 205, 125, 0.18), transparent 24%),
            radial-gradient(circle at 88% 10%, rgba(127, 145, 255, 0.14), transparent 24%),
            linear-gradient(to right, rgba(231, 229, 228, 0.55) 1px, transparent 1px),
            linear-gradient(to bottom, rgba(231, 229, 228, 0.55) 1px, transparent 1px)
          `,
          backgroundSize: 'auto, auto, 24px 24px, 24px 24px',
        }}
      />

      <div className="relative z-10 mx-auto flex w-full max-w-[1320px] flex-1 flex-col px-3 py-4 sm:px-4 md:px-6 md:py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-11 items-center justify-center rounded-2xl border border-border bg-card text-foreground shadow-sm">
              <ShieldCheck className="size-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-semibold text-foreground">管理员页面</h1>
                <Badge variant="outline" className="rounded-full px-2.5 py-0.5 text-xs">
                  站点管理
                </Badge>
                <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-xs">
                  {saveStatus === 'saving' || saveStatus === 'loading' ? (
                    <span className="inline-flex items-center gap-1">
                      <Loader2 className="size-3 animate-spin" />
                      {getStatusLabel(saveStatus)}
                    </span>
                  ) : (
                    getStatusLabel(saveStatus)
                  )}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">
                控制前台输入、协议能力、默认值和右侧功能区，保存后对所有访问者生效。
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline">
              <Link href="/">
                <ArrowLeft className="size-4" />
                返回工作台
              </Link>
            </Button>
            <Button variant="outline" onClick={resetConfig} disabled={!isReady}>
              <RotateCcw className="size-4" />
              恢复默认
            </Button>
          </div>
        </div>

        {!isReady ? (
          <Card className="flex flex-1 items-center justify-center border-border/80 bg-card/95">
            <CardContent className="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground">
              <Loader2 className="size-5 animate-spin" />
              正在读取管理员配置
            </CardContent>
          </Card>
        ) : (
          <div className="grid flex-1 gap-4 xl:grid-cols-[1.1fr_0.9fr]">
          <Card className="border-border/80 bg-card/95">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <SlidersHorizontal className="size-4" />
                输入项管理
              </CardTitle>
              <CardDescription>
                控制工作台左侧各个输入的显示和可编辑状态。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-[minmax(0,1fr)_72px_72px] gap-3 px-3 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                <span>字段</span>
                <span className="text-center">显示</span>
                <span className="text-center">可编辑</span>
              </div>

              {ADMIN_FIELD_OPTIONS.map((item) => (
                <div
                  key={item.key}
                  className="grid grid-cols-[minmax(0,1fr)_72px_72px] items-center gap-3 rounded-2xl border border-border/80 bg-background/75 px-3 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-foreground">
                      {item.label}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted-foreground">
                      {item.description}
                    </p>
                  </div>
                  <div className="flex justify-center">
                    <Switch
                      checked={config.fields[item.key].visible}
                      onCheckedChange={(checked) =>
                        updateField(item.key, 'visible', checked)
                      }
                    />
                  </div>
                  <div className="flex justify-center">
                    <Switch
                      checked={config.fields[item.key].enabled}
                      onCheckedChange={(checked) =>
                        updateField(item.key, 'enabled', checked)
                      }
                    />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border-border/80 bg-card/95">
            <CardHeader>
              <CardTitle>协议与功能开关</CardTitle>
              <CardDescription>
                控制协议可用性，以及右侧调试、下载、多图等行为。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-3">
                <Label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  协议可用性
                </Label>
                <div className="grid gap-3">
                  {PROTOCOL_OPTIONS.map((item) => (
                    <div
                      key={item.value}
                      className="flex items-center justify-between rounded-2xl border border-border/80 bg-background/75 px-4 py-3"
                    >
                      <div>
                        <p className="text-sm font-medium text-foreground">
                          {item.label}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {item.description}
                        </p>
                      </div>
                      <Switch
                        checked={config.protocols[item.value]}
                        onCheckedChange={(checked) =>
                          updateProtocol(item.value, checked)
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>

              <Separator />

              <div className="space-y-3">
                <Label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  前台功能
                </Label>
                <div className="grid gap-3">
                  {ADMIN_FEATURE_OPTIONS.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center justify-between rounded-2xl border border-border/80 bg-background/75 px-4 py-3"
                    >
                      <div className="pr-4">
                        <p className="text-sm font-medium text-foreground">
                          {item.label}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {item.description}
                        </p>
                      </div>
                      <Switch
                        checked={config.features[item.key]}
                        onCheckedChange={(checked) =>
                          updateFeature(item.key, checked)
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/80 bg-card/95 xl:col-span-2">
            <CardHeader>
              <CardTitle>默认值与兜底值</CardTitle>
              <CardDescription>
                当某个输入被隐藏或禁用时，前台会优先使用这里的值作为兜底。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-3">
                <Label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  当前生效默认值
                </Label>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">协议</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {defaultProtocolOption.label}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">模式</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {effectiveMode}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-muted-foreground">Base URL</p>
                      <Badge variant="outline" className="rounded-full px-2 py-0 text-[11px]">
                        {config.defaults.baseUrl.trim() ? '管理员设置' : '协议预设'}
                      </Badge>
                    </div>
                    <p className="mt-1 break-all text-sm font-medium text-foreground">
                      {effectiveBaseUrl}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-muted-foreground">Model</p>
                      <Badge variant="outline" className="rounded-full px-2 py-0 text-[11px]">
                        {config.defaults.model.trim() ? '管理员设置' : '协议预设'}
                      </Badge>
                    </div>
                    <p className="mt-1 break-all text-sm font-medium text-foreground">
                      {effectiveModel}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">API Key</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {maskApiKey(config.defaults.apiKey)}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">画幅</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {getOptionLabel(
                        ASPECT_RATIO_OPTIONS,
                        config.defaults.aspectRatio,
                      )}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">分辨率</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {getOptionLabel(
                        RESOLUTION_OPTIONS,
                        config.defaults.resolution,
                      )}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">质量</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {effectiveQuality}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">数量</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {getOptionLabel(
                        IMAGE_COUNT_OPTIONS,
                        config.defaults.imageCount,
                      )}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">返回格式</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {effectiveResponseFormat}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3">
                    <p className="text-xs text-muted-foreground">编辑字段名</p>
                    <p className="mt-1 text-sm font-medium text-foreground">
                      {effectiveEditFieldName}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3 md:col-span-2 xl:col-span-1">
                    <p className="text-xs text-muted-foreground">Prompt</p>
                    <p className="mt-1 line-clamp-3 text-sm font-medium text-foreground">
                      {effectivePrompt || '未设置'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-border/80 bg-background/75 px-4 py-3 md:col-span-2 xl:col-span-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-xs text-muted-foreground">示例 Prompt</p>
                      <Badge variant="outline" className="rounded-full px-2 py-0 text-[11px]">
                        {examplePromptCount} 条
                      </Badge>
                    </div>
                    <p className="mt-1 line-clamp-3 text-sm font-medium text-foreground">
                      {effectiveExamplePrompts[0] || '未设置'}
                    </p>
                  </div>
                </div>
              </div>

              <Separator />

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-1.5">
                <Label>默认协议</Label>
                <Select
                  value={config.defaults.protocol}
                  onValueChange={(value) =>
                    updateDefault('protocol', value as ProviderProtocol)
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择协议" />
                  </SelectTrigger>
                  <SelectContent>
                    {enabledProtocols.map((protocol) => {
                      const option = PROTOCOL_OPTIONS.find(
                        (item) => item.value === protocol,
                      )
                      return option ? (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ) : null
                    })}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>默认模式</Label>
                <Select
                  value={config.defaults.mode}
                  onValueChange={(value) =>
                    updateDefault('mode', value as AdminConfig['defaults']['mode'])
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择模式" />
                  </SelectTrigger>
                  <SelectContent>
                    {IMAGE_MODE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>默认 Base URL</Label>
                <Input
                  value={config.defaults.baseUrl}
                  onChange={(event) =>
                    updateDefault('baseUrl', event.target.value)
                  }
                  placeholder="可留空，前台走协议默认值"
                />
              </div>

              <div className="space-y-1.5">
                <Label>默认 API Key</Label>
                <Input
                  value={config.defaults.apiKey}
                  onChange={(event) =>
                    updateDefault('apiKey', event.target.value)
                  }
                  placeholder="可作为固定密钥兜底"
                />
              </div>

              <div className="space-y-1.5">
                <Label>默认 Model</Label>
                <Input
                  value={config.defaults.model}
                  onChange={(event) =>
                    updateDefault('model', event.target.value)
                  }
                  placeholder="可留空，前台走拉取结果"
                />
              </div>

              <div className="space-y-1.5">
                <Label>默认画幅</Label>
                <Select
                  value={config.defaults.aspectRatio}
                  onValueChange={(value) =>
                    updateDefault('aspectRatio', value as AdminConfig['defaults']['aspectRatio'])
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择画幅" />
                  </SelectTrigger>
                  <SelectContent>
                    {ASPECT_RATIO_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>默认分辨率</Label>
                <Select
                  value={config.defaults.resolution}
                  onValueChange={(value) =>
                    updateDefault('resolution', value as AdminConfig['defaults']['resolution'])
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择分辨率" />
                  </SelectTrigger>
                  <SelectContent>
                    {RESOLUTION_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>默认质量</Label>
                <Select
                  value={config.defaults.quality}
                  onValueChange={(value) =>
                    updateDefault('quality', value as AdminConfig['defaults']['quality'])
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择质量" />
                  </SelectTrigger>
                  <SelectContent>
                    {IMAGE_QUALITY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>默认数量</Label>
                <Select
                  value={config.defaults.imageCount}
                  onValueChange={(value) =>
                    updateDefault('imageCount', value as AdminConfig['defaults']['imageCount'])
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择数量" />
                  </SelectTrigger>
                  <SelectContent>
                    {IMAGE_COUNT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>默认返回格式</Label>
                <Select
                  value={config.defaults.responseFormat}
                  onValueChange={(value) =>
                    updateDefault(
                      'responseFormat',
                      value as AdminConfig['defaults']['responseFormat'],
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择返回格式" />
                  </SelectTrigger>
                  <SelectContent>
                    {IMAGE_RESPONSE_FORMAT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>编辑字段兼容策略</Label>
                <Select
                  value={config.defaults.editFieldName}
                  onValueChange={(value) =>
                    updateDefault(
                      'editFieldName',
                      value as AdminConfig['defaults']['editFieldName'],
                    )
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="选择字段策略" />
                  </SelectTrigger>
                  <SelectContent>
                    {EDIT_FILE_FIELD_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 md:col-span-2 xl:col-span-1">
                <Label>默认 Prompt</Label>
                <Textarea
                  value={config.defaults.prompt}
                  onChange={(event) =>
                    updateDefault('prompt', event.target.value)
                  }
                  placeholder="提示词输入被收起时可用这里兜底"
                  className="min-h-[96px] resize-none"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2 xl:col-span-3">
                <div className="flex items-center justify-between gap-3">
                  <Label>示例 Prompt 列表</Label>
                  <Badge variant="outline" className="rounded-full px-2 py-0 text-[11px]">
                    最多 {MAX_EXAMPLE_PROMPT_COUNT} 条
                  </Badge>
                </div>
                <Textarea
                  value={examplePromptsText}
                  onChange={(event) =>
                    updateDefault(
                      'examplePrompts',
                      parseExamplePromptsInput(event.target.value),
                    )
                  }
                  rows={10}
                  placeholder="使用空行分隔多条示例 Prompt。前台“换个示例”会从这里循环读取。"
                />
                <p className="text-xs text-muted-foreground">
                  当前显示 {examplePromptCount} 条；未保存自定义前，默认展示内置示例。
                </p>
              </div>
              </div>
            </CardContent>
          </Card>
          </div>
        )}
      </div>
    </div>
  )
}
