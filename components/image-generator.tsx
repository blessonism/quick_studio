'use client'

import Image from 'next/image'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Check,
  Copy,
  Dices,
  Download,
  Eye,
  EyeOff,
  Image as ImageGlyph,
  Key,
  Layers3,
  Loader2,
  Upload,
  X,
  Server,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  DEFAULT_ADMIN_CONFIG,
  getEnabledProtocols,
  type AdminConfig,
} from '@/lib/admin-config'
import { fetchSiteAdminConfig } from '@/lib/admin-config-client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  ASPECT_RATIO_OPTIONS,
  BUILTIN_EXAMPLE_PROMPTS,
  clampImageCount,
  DEFAULT_IMAGE_SETTINGS,
  IMAGE_MODE_OPTIONS,
  IMAGE_COUNT_OPTIONS,
  IMAGE_QUALITY_OPTIONS,
  IMAGE_RESPONSE_FORMAT_OPTIONS,
  IMAGE_SETTINGS_STORAGE_KEY,
  formatFileSize,
  getImageCountLimit,
  LEGACY_IMAGE_SETTINGS_STORAGE_KEY,
  MAX_REFERENCE_IMAGE_COUNT,
  MAX_REFERENCE_IMAGE_SIZE_BYTES,
  MAX_REFERENCE_IMAGE_TOTAL_BYTES,
  PROTOCOL_OPTIONS,
  RESOLUTION_OPTIONS,
  getProtocolPreset,
  type GeneratedImageResult,
  type ImageTaskDiagnostics,
  type ModelOption,
  type ProviderProtocol,
  storedImageSettingsSchema,
  type StoredImageSettings,
} from '@/lib/image-generation'
const LEGACY_DEFAULT_BASE_URLS = new Set([
  'https://api.openai.com/v1',
  'https://generativelanguage.googleapis.com/v1beta',
])
const LEGACY_DEFAULT_OPENAI_MODELS = new Set(['gpt-image-1'])

type PreviewTab = 'preview' | 'details'
type Phase = 'idle' | 'preparing' | 'generating' | 'done'

interface ReferenceImageDraft {
  id: string
  file: File
  previewUrl: string
  name: string
  mimeType: string
  sizeBytes: number
}

interface SubmittedReferenceImageSnapshot {
  name: string
  mimeType: string
  sizeBytes: number
}

interface SubmittedRequestSnapshot {
  prompt: string
  settings: StoredImageSettings
  referenceImages: SubmittedReferenceImageSnapshot[]
  submittedAt: string
}

function getExamplePrompts(adminConfig: AdminConfig) {
  const configuredPrompts = adminConfig.defaults.examplePrompts
    .map((item) => item.trim())
    .filter(Boolean)

  return configuredPrompts.length > 0 ? configuredPrompts : BUILTIN_EXAMPLE_PROMPTS
}

function parseStoredSettings() {
  if (typeof window === 'undefined') return DEFAULT_IMAGE_SETTINGS

  const raw =
    window.localStorage.getItem(IMAGE_SETTINGS_STORAGE_KEY) ??
    window.localStorage.getItem(LEGACY_IMAGE_SETTINGS_STORAGE_KEY)
  if (!raw) return DEFAULT_IMAGE_SETTINGS

  try {
    const parsed = storedImageSettingsSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) return DEFAULT_IMAGE_SETTINGS
    const protocolPreset = getProtocolPreset(parsed.data.protocol)

    if (
      parsed.data.protocol === 'openai' &&
      LEGACY_DEFAULT_OPENAI_MODELS.has(parsed.data.model)
    ) {
      return {
        ...parsed.data,
        model: protocolPreset.defaultModel,
      }
    }

    if (LEGACY_DEFAULT_BASE_URLS.has(parsed.data.baseUrl)) {
      return {
        ...parsed.data,
        baseUrl: protocolPreset.defaultBaseUrl,
      }
    }

    return parsed.data
  } catch {
    return DEFAULT_IMAGE_SETTINGS
  }
}

function canUseEditMode(protocol: ProviderProtocol, adminConfig: AdminConfig) {
  return (
    protocol === 'openai' &&
    adminConfig.features.imageEdit &&
    adminConfig.fields.referenceImages.visible &&
    adminConfig.fields.referenceImages.enabled
  )
}

function applyAdminConfigToSettings(
  current: StoredImageSettings,
  adminConfig: AdminConfig,
) {
  const enabledProtocols = getEnabledProtocols(adminConfig)
  const protocol =
    enabledProtocols.includes(current.protocol)
      ? current.protocol
      : enabledProtocols.includes(adminConfig.defaults.protocol)
        ? adminConfig.defaults.protocol
        : enabledProtocols[0]

  const protocolPreset = getProtocolPreset(protocol)
  const fallbackMode =
    canUseEditMode(protocol, adminConfig) && adminConfig.defaults.mode === 'edit'
      ? 'edit'
      : 'generate'
  const next: StoredImageSettings = {
    ...current,
    protocol,
    mode:
      adminConfig.fields.mode.visible && adminConfig.fields.mode.enabled
        ? current.mode
        : fallbackMode,
    aspectRatio:
      adminConfig.fields.aspectRatio.visible && adminConfig.fields.aspectRatio.enabled
        ? current.aspectRatio
        : adminConfig.defaults.aspectRatio,
    resolution:
      adminConfig.fields.resolution.visible && adminConfig.fields.resolution.enabled
        ? current.resolution
        : adminConfig.defaults.resolution,
    imageCount:
      adminConfig.fields.imageCount.visible && adminConfig.fields.imageCount.enabled
        ? current.imageCount
        : adminConfig.defaults.imageCount,
    quality:
      adminConfig.fields.quality.visible && adminConfig.fields.quality.enabled
        ? current.quality
        : adminConfig.defaults.quality,
    responseFormat:
      adminConfig.fields.responseFormat.visible &&
      adminConfig.fields.responseFormat.enabled
        ? current.responseFormat
        : adminConfig.defaults.responseFormat,
    baseUrl: current.baseUrl.trim(),
    apiKey: current.apiKey.trim(),
    model: current.model.trim(),
  }

  const fallbackBaseUrl =
    adminConfig.defaults.baseUrl.trim() || protocolPreset.defaultBaseUrl
  const fallbackApiKey = adminConfig.defaults.apiKey.trim()
  const fallbackModel =
    adminConfig.defaults.model.trim() || protocolPreset.defaultModel

  if (
    !next.baseUrl ||
    !adminConfig.fields.baseUrl.visible ||
    !adminConfig.fields.baseUrl.enabled
  ) {
    next.baseUrl = fallbackBaseUrl
  }

  if (
    (!next.apiKey && fallbackApiKey) ||
    ((!adminConfig.fields.apiKey.visible || !adminConfig.fields.apiKey.enabled) &&
      fallbackApiKey)
  ) {
    next.apiKey = fallbackApiKey
  }

  if (
    !next.model ||
    !adminConfig.fields.model.visible ||
    !adminConfig.fields.model.enabled
  ) {
    next.model = fallbackModel
  }

  if (!canUseEditMode(protocol, adminConfig)) {
    next.mode = 'generate'
  }

  next.imageCount = clampImageCount(next.imageCount, next.protocol, next.model)

  return next
}

function applyAdminConfigToPrompt(prompt: string, adminConfig: AdminConfig) {
  const fallbackPrompt =
    adminConfig.defaults.prompt.trim() || getExamplePrompts(adminConfig)[0]

  if (!adminConfig.fields.prompt.visible || !adminConfig.fields.prompt.enabled) {
    return fallbackPrompt
  }

  const normalizedPrompt = prompt.trim()
  if (!normalizedPrompt) {
    return fallbackPrompt
  }

  if (
    adminConfig.defaults.examplePrompts.length > 0 &&
    BUILTIN_EXAMPLE_PROMPTS.some((item) => item === normalizedPrompt)
  ) {
    return fallbackPrompt
  }

  return prompt
}

function isValidBaseUrl(value: string) {
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

function createReferenceImageDraft(file: File): ReferenceImageDraft {
  return {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${file.name}-${file.lastModified}-${file.size}-${Math.random().toString(36).slice(2)}`,
    file,
    previewUrl: URL.createObjectURL(file),
    name: file.name,
    mimeType: file.type || 'image/png',
    sizeBytes: file.size,
  }
}

function sumReferenceImageBytes(
  images: Array<{ sizeBytes: number }>,
) {
  return images.reduce((total, image) => total + image.sizeBytes, 0)
}

export function ImageGenerator() {
  const [adminConfig, setAdminConfig] = useState<AdminConfig>(DEFAULT_ADMIN_CONFIG)
  const [isAdminConfigReady, setIsAdminConfigReady] = useState(false)
  const [settings, setSettings] = useState<StoredImageSettings>(
    DEFAULT_IMAGE_SETTINGS,
  )
  const [prompt, setPrompt] = useState<string>(BUILTIN_EXAMPLE_PROMPTS[0])
  const [activeTab, setActiveTab] = useState<PreviewTab>('preview')
  const [isGenerating, setIsGenerating] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<GeneratedImageResult | null>(null)
  const [lastDiagnostics, setLastDiagnostics] =
    useState<ImageTaskDiagnostics | null>(null)
  const [lastSubmittedRequest, setLastSubmittedRequest] =
    useState<SubmittedRequestSnapshot | null>(null)
  const [modelOptions, setModelOptions] = useState<ModelOption[]>([])
  const [isLoadingModels, setIsLoadingModels] = useState(false)
  const [modelLoadError, setModelLoadError] = useState<string | null>(null)
  const [selectedImageIndex, setSelectedImageIndex] = useState(0)
  const [showApiKey, setShowApiKey] = useState(false)
  const [exampleIndex, setExampleIndex] = useState(0)
  const [copiedPrompt, setCopiedPrompt] = useState(false)
  const [referenceImages, setReferenceImages] = useState<ReferenceImageDraft[]>([])
  const [imageDimensions, setImageDimensions] = useState<{
    width: number
    height: number
  } | null>(null)
  const latestSettingsRef = useRef<StoredImageSettings>(DEFAULT_IMAGE_SETTINGS)
  const latestPromptRef = useRef<string>(BUILTIN_EXAMPLE_PROMPTS[0])
  const latestReferenceImagesRef = useRef<ReferenceImageDraft[]>([])
  const referenceInputRef = useRef<HTMLInputElement | null>(null)
  const modelRequestKeyRef = useRef('')
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const hasLoadedAdminConfigRef = useRef(false)
  const isLoadingAdminConfigRef = useRef(false)
  const isMountedRef = useRef(true)

  const loadAdminConfig = useCallback(async (silent = false) => {
    if (isLoadingAdminConfigRef.current) return
    isLoadingAdminConfigRef.current = true

    const baseSettings = hasLoadedAdminConfigRef.current
      ? null
      : parseStoredSettings()

    try {
      const nextAdminConfig = await fetchSiteAdminConfig()
      if (!isMountedRef.current) return

      setAdminConfig(nextAdminConfig)
      setSettings((current) => {
        const nextSettings = applyAdminConfigToSettings(
          baseSettings ?? current,
          nextAdminConfig,
        )
        latestSettingsRef.current = nextSettings
        return nextSettings
      })
      setPrompt((current) => {
        const nextPrompt = applyAdminConfigToPrompt(current, nextAdminConfig)
        latestPromptRef.current = nextPrompt
        return nextPrompt
      })
    } catch (error) {
      if (!isMountedRef.current) return

      setAdminConfig(DEFAULT_ADMIN_CONFIG)
      setSettings((current) => {
        const nextSettings = applyAdminConfigToSettings(
          baseSettings ?? current,
          DEFAULT_ADMIN_CONFIG,
        )
        latestSettingsRef.current = nextSettings
        return nextSettings
      })
      setPrompt((current) => {
        const nextPrompt = applyAdminConfigToPrompt(current, DEFAULT_ADMIN_CONFIG)
        latestPromptRef.current = nextPrompt
        return nextPrompt
      })

      if (!silent) {
        toast.error(
          error instanceof Error
            ? error.message
            : '管理员配置读取失败，已使用默认配置',
        )
      }
    } finally {
      isLoadingAdminConfigRef.current = false
      if (!isMountedRef.current) return
      hasLoadedAdminConfigRef.current = true
      setIsAdminConfigReady(true)
    }
  }, [])

  useEffect(() => {
    const loadTimer = window.setTimeout(() => {
      void loadAdminConfig()
    }, 0)

    return () => {
      window.clearTimeout(loadTimer)
      isMountedRef.current = false
      latestReferenceImagesRef.current.forEach((image) => {
        URL.revokeObjectURL(image.previewUrl)
      })
    }
  }, [loadAdminConfig])

  useEffect(() => {
    const handleFocus = () => {
      void loadAdminConfig(true)
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void loadAdminConfig(true)
      }
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [loadAdminConfig])

  useEffect(() => {
    window.localStorage.setItem(
      IMAGE_SETTINGS_STORAGE_KEY,
      JSON.stringify(settings),
    )
  }, [settings])

  useEffect(() => {
    latestSettingsRef.current = settings
  }, [settings])

  useEffect(() => {
    latestPromptRef.current = prompt
  }, [prompt])

  useEffect(() => {
    latestReferenceImagesRef.current = referenceImages
  }, [referenceImages])

  const stopProgressTimer = useCallback(() => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current)
      progressIntervalRef.current = null
    }
  }, [])

  const startProgressTimer = useCallback(() => {
    stopProgressTimer()
    setProgress(0)

    progressIntervalRef.current = setInterval(() => {
      setProgress((current) => {
        if (current >= 92) return current
        if (current >= 80) return current + 1
        if (current >= 60) return current + 2
        if (current >= 40) return current + 3
        return current + 4
      })
    }, 320)
  }, [stopProgressTimer])

  useEffect(() => {
    return () => stopProgressTimer()
  }, [stopProgressTimer])

  const selectedImage = result
    ? result.images[selectedImageIndex] ?? result.images[0] ?? null
    : null

  const loadModelOptions = useCallback(async () => {
    const baseUrl = settings.baseUrl.trim()
    const apiKey = settings.apiKey.trim()

    if (!baseUrl || !apiKey) {
      setModelOptions([])
      setModelLoadError(null)
      setIsLoadingModels(false)
      modelRequestKeyRef.current = ''
      return
    }

    try {
      new URL(baseUrl)
    } catch {
      setModelOptions([])
      setModelLoadError(null)
      setIsLoadingModels(false)
      modelRequestKeyRef.current = ''
      return
    }

    const requestKey = `${settings.protocol}::${baseUrl}::${apiKey}`
    if (modelRequestKeyRef.current === requestKey && modelOptions.length > 0) {
      return
    }

    setIsLoadingModels(true)
    setModelLoadError(null)

    try {
      const response = await fetch('/api/list-models', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          protocol: settings.protocol,
          baseUrl,
          apiKey,
        }),
      })

      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new Error(
          payload?.error || `模型列表获取失败（${response.status}）`,
        )
      }

      const nextOptions = Array.isArray(payload?.models)
        ? payload.models.filter(
            (item: unknown): item is ModelOption =>
              Boolean(
                item &&
                  typeof (item as ModelOption).value === 'string' &&
                  (item as ModelOption).value.trim() &&
                  typeof (item as ModelOption).label === 'string' &&
                  (item as ModelOption).label.trim(),
              ),
          )
        : []

      modelRequestKeyRef.current = requestKey
      setModelOptions(nextOptions)
      setSettings((current) => {
        const hasCurrentModel = nextOptions.some(
          (item: ModelOption) => item.value === current.model,
        )
        if (hasCurrentModel) return current

        const protocolPreset = getProtocolPreset(current.protocol)
        const nextModel =
          nextOptions.find(
            (item: ModelOption) => item.value === protocolPreset.defaultModel,
          )
            ?.value ??
          nextOptions[0]?.value ??
          current.model

        return nextModel === current.model
          ? current
          : { ...current, model: nextModel }
      })
    } catch (loadError) {
      modelRequestKeyRef.current = ''
      setModelOptions([])
      setModelLoadError(
        loadError instanceof Error
          ? loadError.message
          : '模型列表获取失败，请稍后重试',
      )
    } finally {
      setIsLoadingModels(false)
    }
  }, [settings.protocol, settings.baseUrl, settings.apiKey, modelOptions.length])

  useEffect(() => {
    const resetTimer = window.setTimeout(() => {
      const baseUrl = settings.baseUrl.trim()
      const apiKey = settings.apiKey.trim()

      if (!baseUrl || !apiKey) {
        modelRequestKeyRef.current = ''
        setModelOptions([])
        setModelLoadError(null)
        setIsLoadingModels(false)
        return
      }

      try {
        new URL(baseUrl)
      } catch {
        modelRequestKeyRef.current = ''
        setModelOptions([])
        setModelLoadError(null)
        setIsLoadingModels(false)
        return
      }

      const requestKey = `${settings.protocol}::${baseUrl}::${apiKey}`
      if (modelRequestKeyRef.current !== requestKey) {
        modelRequestKeyRef.current = ''
        setModelOptions([])
        setModelLoadError(null)
      }
    }, 0)

    return () => {
      window.clearTimeout(resetTimer)
    }
  }, [settings.protocol, settings.baseUrl, settings.apiKey])

  useEffect(() => {
    const nextImageCount = clampImageCount(
      settings.imageCount,
      settings.protocol,
      settings.model,
    )
    if (nextImageCount === settings.imageCount) {
      return
    }

    setSettings((current) => {
      if (current.imageCount === nextImageCount) {
        return current
      }

      const nextSettings = { ...current, imageCount: nextImageCount }
      latestSettingsRef.current = nextSettings
      return nextSettings
    })
    toast.warning(`当前模型最多支持 ${nextImageCount} 张输出，已自动调整数量。`)
  }, [settings.imageCount, settings.model, settings.protocol])

  const updateSettings = useCallback(
    <K extends keyof StoredImageSettings>(
      key: K,
      value: StoredImageSettings[K],
    ) => {
      setSettings((current) => {
        const nextSettings = { ...current, [key]: value }
        latestSettingsRef.current = nextSettings
        return nextSettings
      })
    },
    [],
  )

  const handleModeChange = useCallback(
    (nextMode: StoredImageSettings['mode']) => {
      if (nextMode === 'edit' && !canUseEditMode(settings.protocol, adminConfig)) {
        toast.error('当前协议或站点配置不支持参考图编辑')
        return
      }

      updateSettings('mode', nextMode)
    },
    [adminConfig, settings.protocol, updateSettings],
  )

  const handleProtocolChange = useCallback((nextProtocol: ProviderProtocol) => {
    setSettings((current) => {
      const enabledProtocols = getEnabledProtocols(adminConfig)
      if (!enabledProtocols.includes(nextProtocol)) {
        return current
      }

      const currentPreset = getProtocolPreset(current.protocol)
      const nextPreset = getProtocolPreset(nextProtocol)

      const nextSettings = {
        ...current,
        protocol: nextProtocol,
        mode:
          nextProtocol === 'openai' && canUseEditMode(nextProtocol, adminConfig)
            ? current.mode
            : 'generate',
        baseUrl:
          !current.baseUrl || current.baseUrl === currentPreset.defaultBaseUrl
            ? nextPreset.defaultBaseUrl
            : current.baseUrl,
        model:
          !current.model || current.model === currentPreset.defaultModel
            ? nextPreset.defaultModel
            : current.model,
      }
      nextSettings.imageCount = clampImageCount(
        current.imageCount,
        nextSettings.protocol,
        nextSettings.model,
      )
      latestSettingsRef.current = nextSettings
      return nextSettings
    })
  }, [adminConfig])

  const handleReferenceFilesChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? [])
      event.target.value = ''

      if (files.length === 0) return

      const invalidFiles = files.filter((file) => !file.type.startsWith('image/'))
      if (invalidFiles.length > 0) {
        toast.error('仅支持上传图片文件')
      }

      const imageFiles = files.filter((file) => file.type.startsWith('image/'))
      if (imageFiles.length === 0) return

      const currentImages = latestReferenceImagesRef.current
      const availableSlots = MAX_REFERENCE_IMAGE_COUNT - currentImages.length
      if (availableSlots <= 0) {
        toast.error(`最多上传 ${MAX_REFERENCE_IMAGE_COUNT} 张参考图`)
        return
      }

      const acceptedBySize = imageFiles.filter((file) => {
        if (file.size > MAX_REFERENCE_IMAGE_SIZE_BYTES) {
          return false
        }

        return true
      })

      if (acceptedBySize.length < imageFiles.length) {
        toast.error(`单张参考图不能超过 ${formatFileSize(MAX_REFERENCE_IMAGE_SIZE_BYTES)}`)
      }

      if (acceptedBySize.length === 0) {
        return
      }

      const selectedFiles = acceptedBySize.slice(0, availableSlots)
      if (selectedFiles.length < acceptedBySize.length) {
        toast.error(`最多上传 ${MAX_REFERENCE_IMAGE_COUNT} 张参考图`)
      }

      try {
        const currentBytes = sumReferenceImageBytes(currentImages)
        let accumulatedBytes = currentBytes
        const nextFiles: File[] = []

        for (const file of selectedFiles) {
          if (accumulatedBytes + file.size > MAX_REFERENCE_IMAGE_TOTAL_BYTES) {
            toast.error(
              `参考图总大小不能超过 ${formatFileSize(MAX_REFERENCE_IMAGE_TOTAL_BYTES)}`,
            )
            break
          }

          accumulatedBytes += file.size
          nextFiles.push(file)
        }

        if (nextFiles.length === 0) {
          return
        }

        const nextImages = nextFiles.map(createReferenceImageDraft)
        setReferenceImages((current) => {
          const mergedImages = [...current, ...nextImages]
          latestReferenceImagesRef.current = mergedImages
          return mergedImages
        })
      } catch (uploadError) {
        toast.error(
          uploadError instanceof Error
            ? uploadError.message
            : '读取参考图失败，请重试',
        )
      }
    },
    [],
  )

  const removeReferenceImage = useCallback((index: number) => {
    setReferenceImages((current) => {
      const removedImage = current[index]
      if (removedImage) {
        URL.revokeObjectURL(removedImage.previewUrl)
      }
      const nextImages = current.filter((_, itemIndex) => itemIndex !== index)
      latestReferenceImagesRef.current = nextImages
      return nextImages
    })
  }, [])

  const handleGenerate = useCallback(async () => {
    const nextSettings = latestSettingsRef.current
    const nextPrompt = latestPromptRef.current.trim()
    const nextReferenceImages = latestReferenceImagesRef.current

    if (isGenerating) return

    if (!nextPrompt) {
      setError('请先输入提示词')
      return
    }

    if (
      !nextSettings.baseUrl.trim() ||
      !nextSettings.apiKey.trim() ||
      !nextSettings.model.trim()
    ) {
      setError('请先补全 Base URL、API Key 和模型')
      return
    }

    if (nextSettings.mode === 'edit' && nextReferenceImages.length === 0) {
      setError('编辑模式至少需要上传一张参考图')
      return
    }

    const submittedRequest: SubmittedRequestSnapshot = {
      prompt: nextPrompt,
      settings: { ...nextSettings },
      referenceImages:
        nextSettings.mode === 'edit'
          ? nextReferenceImages.map((image) => ({
              name: image.name,
              mimeType: image.mimeType,
              sizeBytes: image.sizeBytes,
            }))
          : [],
      submittedAt: new Date().toISOString(),
    }

    setIsGenerating(true)
    setPhase('preparing')
    setError(null)
    setResult(null)
    setLastDiagnostics(null)
    setLastSubmittedRequest(submittedRequest)
    setActiveTab('preview')
    setImageDimensions(null)
    startProgressTimer()

    try {
      setPhase('generating')
      const requestBody = new FormData()
      requestBody.set('protocol', submittedRequest.settings.protocol)
      requestBody.set('mode', submittedRequest.settings.mode)
      requestBody.set('baseUrl', submittedRequest.settings.baseUrl)
      requestBody.set('apiKey', submittedRequest.settings.apiKey)
      requestBody.set('model', submittedRequest.settings.model)
      requestBody.set('aspectRatio', submittedRequest.settings.aspectRatio)
      requestBody.set('resolution', submittedRequest.settings.resolution)
      requestBody.set('imageCount', submittedRequest.settings.imageCount)
      requestBody.set('quality', submittedRequest.settings.quality)
      requestBody.set('responseFormat', submittedRequest.settings.responseFormat)
      requestBody.set('prompt', submittedRequest.prompt)
      requestBody.set('editFieldName', adminConfig.defaults.editFieldName)

      if (submittedRequest.settings.mode === 'edit') {
        for (const image of nextReferenceImages) {
          requestBody.append('referenceImages', image.file, image.name)
        }
      }

      const response = await fetch('/api/generate-image', {
        method: 'POST',
        body: requestBody,
      })

      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        setLastDiagnostics(
          payload?.diagnostics && typeof payload.diagnostics === 'object'
            ? (payload.diagnostics as ImageTaskDiagnostics)
            : null,
        )
        throw new Error(payload?.error || `生成失败（${response.status}）`)
      }

      const nextResult = payload as GeneratedImageResult
      setResult(nextResult)
      setLastDiagnostics(nextResult.diagnostics)
      setSelectedImageIndex(0)
      setProgress(100)
      setPhase('done')
      if (nextResult.warnings.length > 0) {
        toast.warning(nextResult.warnings[0])
      } else {
        toast.success(
          submittedRequest.settings.mode === 'edit' ? '图片已编辑' : '图片已生成',
        )
      }
    } catch (generationError) {
      const message =
        generationError instanceof Error
          ? generationError.message
          : '图片生成失败，请稍后再试'
      setError(message)
      setPhase('idle')
      setProgress(0)
    } finally {
      stopProgressTimer()
      setIsGenerating(false)
    }
  }, [
    adminConfig.defaults.editFieldName,
    isGenerating,
    startProgressTimer,
    stopProgressTimer,
  ])

  const handleDownload = useCallback(() => {
    if (!selectedImage) return

    const extension = selectedImage.mimeType.includes('jpeg')
      ? 'jpg'
      : selectedImage.mimeType.includes('webp')
        ? 'webp'
        : 'png'

    const link = document.createElement('a')
    link.href = selectedImage.imageDataUrl
    link.download = `quick-studio-${Date.now()}.${extension}`
    link.click()
  }, [selectedImage])

  const handleCopyPrompt = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(prompt.trim())
      setCopiedPrompt(true)
      setTimeout(() => setCopiedPrompt(false), 1800)
    } catch {
      toast.error('复制提示词失败')
    }
  }, [prompt])

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault()
        handleGenerate()
      }
    },
    [handleGenerate],
  )

  const detailsContent =
    result || lastDiagnostics
      ? JSON.stringify(
          {
            status: result ? 'success' : error ? 'error' : 'idle',
            error,
            prompt: lastSubmittedRequest?.prompt ?? result?.prompt ?? prompt.trim(),
            submittedRequest: lastSubmittedRequest
              ? {
                  submittedAt: lastSubmittedRequest.submittedAt,
                  mode: lastSubmittedRequest.settings.mode,
                  protocol: lastSubmittedRequest.settings.protocol,
                  model: lastSubmittedRequest.settings.model,
                  imageCount: Number(lastSubmittedRequest.settings.imageCount),
                  quality: lastSubmittedRequest.settings.quality,
                  responseFormat: lastSubmittedRequest.settings.responseFormat,
                  referenceImageCount: lastSubmittedRequest.referenceImages.length,
                }
              : null,
            provider: result?.provider ?? null,
            warnings: result?.warnings ?? [],
            images:
              result?.images.map((image, index) => ({
                index: index + 1,
                mimeType: image.mimeType,
                sourceType: image.sourceType,
                revisedPrompt: image.revisedPrompt,
              })) ?? [],
            selectedImage: selectedImage ? selectedImageIndex + 1 : null,
            imageDimensions,
            textResponse: result?.textResponse ?? null,
            generatedAt: result?.generatedAt ?? null,
            diagnostics: (() => {
              const diagnostics = result?.diagnostics ?? lastDiagnostics
              if (!diagnostics) return null

              return {
                ...diagnostics,
                attempts: adminConfig.features.requestAttempts
                  ? diagnostics.attempts
                  : [],
              }
            })(),
          },
          null,
          2,
        )
      : ''

  const protocolPreset = getProtocolPreset(settings.protocol)
  const examplePrompts = getExamplePrompts(adminConfig)
  const resolvedActiveTab =
    adminConfig.features.detailsTab ? activeTab : 'preview'
  const editModeSupported = canUseEditMode(settings.protocol, adminConfig)
  const imageCountLimit = getImageCountLimit(settings.protocol, settings.model)
  const imageCountOptions = IMAGE_COUNT_OPTIONS.filter(
    (option) => Number(option.value) <= imageCountLimit,
  )
  const visibleProtocolOptions = PROTOCOL_OPTIONS.filter(
    (option) => adminConfig.protocols[option.value],
  )
  const visibleTabs: PreviewTab[] = adminConfig.features.detailsTab
    ? ['preview', 'details']
    : ['preview']
  const showModeControl = adminConfig.fields.mode.visible
  const showResolutionControl = adminConfig.fields.resolution.visible
  const showImageCountControl =
    settings.protocol === 'openai' && adminConfig.fields.imageCount.visible
  const showQualityControl = adminConfig.fields.quality.visible
  const showResponseFormatControl = adminConfig.fields.responseFormat.visible
  const showReferenceImageUploader =
    settings.mode === 'edit' &&
    adminConfig.features.imageEdit &&
    adminConfig.fields.referenceImages.visible
  const showImageControls =
    adminConfig.fields.aspectRatio.visible ||
    showResolutionControl ||
    showImageCountControl ||
    showQualityControl ||
    showResponseFormatControl
  const shouldValidateModelSelection =
    adminConfig.fields.model.visible && adminConfig.fields.model.enabled
  const hasValidSelectedModel = modelOptions.some(
    (item) => item.value === settings.model,
  )
  const canSubmitWithModel = shouldValidateModelSelection
    ? hasValidSelectedModel
    : Boolean(settings.model.trim())
  const safeExampleIndex =
    exampleIndex < examplePrompts.length ? exampleIndex : 0
  const canOpenModelSelect =
    Boolean(settings.baseUrl.trim()) &&
    Boolean(settings.apiKey.trim()) &&
    isValidBaseUrl(settings.baseUrl.trim())
  const modelPlaceholder = !settings.baseUrl.trim()
    ? '先输入 Base URL'
    : !settings.apiKey.trim()
      ? '先输入 API Key'
      : !isValidBaseUrl(settings.baseUrl.trim())
        ? 'Base URL 格式不正确'
      : isLoadingModels
        ? '正在拉取模型'
        : modelLoadError
          ? '模型拉取失败'
          : modelOptions.length === 0
            ? '点击下拉拉取模型'
            : '选择模型'
  const submitLabel = settings.mode === 'edit' ? '开始编辑' : '开始生成'

  if (!isAdminConfigReady) {
    return (
      <div className="flex h-full w-full min-w-0 flex-1 items-center justify-center bg-card">
        <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
          正在同步站点配置
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full w-full min-w-0 flex-1 flex-col md:flex-row">
      <aside className="flex w-full shrink-0 flex-col border-b border-border bg-card md:w-[340px] md:border-b-0 md:border-r xl:w-[388px]">
        <div className="flex flex-1 flex-col overflow-y-auto p-4">
          {adminConfig.fields.protocol.visible && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                Protocol
              </span>
              <div
                className={`grid gap-2 ${
                  visibleProtocolOptions.length === 1
                    ? 'grid-cols-1'
                    : 'grid-cols-2'
                }`}
              >
                {visibleProtocolOptions.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => handleProtocolChange(option.value)}
                    disabled={isGenerating || !adminConfig.fields.protocol.enabled}
                    className={`flex items-center justify-center rounded-lg border px-3 py-3 text-center transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                      settings.protocol === option.value
                        ? 'border-foreground bg-foreground text-background'
                        : 'border-input bg-background text-foreground hover:bg-accent'
                    }`}
                  >
                    <p className="text-sm font-semibold">{option.label}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {showModeControl && (
            <>
              {adminConfig.fields.protocol.visible && (
                <div className="my-5 border-t border-border" />
              )}
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  <Layers3 className="size-3.5" />
                  任务模式
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {IMAGE_MODE_OPTIONS.map((option) => {
                    const disabled =
                      isGenerating ||
                      !adminConfig.fields.mode.enabled ||
                      (option.value === 'edit' && !editModeSupported)

                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => handleModeChange(option.value)}
                        disabled={disabled}
                        className={`rounded-xl border px-3 py-2 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                          settings.mode === option.value
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-input bg-background text-foreground hover:bg-accent'
                        }`}
                      >
                        {option.label}
                      </button>
                    )
                  })}
                </div>
                {!editModeSupported && (
                  <p className="text-xs leading-5 text-muted-foreground">
                    当前仅 OpenAI 协议且站点开放上传时支持参考图编辑。
                  </p>
                )}
              </div>
            </>
          )}

          {(adminConfig.fields.baseUrl.visible ||
            adminConfig.fields.model.visible ||
            adminConfig.fields.apiKey.visible) && (
            <>
              {(adminConfig.fields.protocol.visible || showModeControl) && (
                <div className="my-5 border-t border-border" />
              )}
              <div className="space-y-3">
                {adminConfig.fields.baseUrl.visible && (
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                      <Server className="size-3.5" />
                      Base URL
                    </label>
                    <Input
                      value={settings.baseUrl}
                      onChange={(event) => updateSettings('baseUrl', event.target.value)}
                      placeholder={protocolPreset.placeholderBaseUrl}
                      disabled={isGenerating || !adminConfig.fields.baseUrl.enabled}
                    />
                  </div>
                )}

                {adminConfig.fields.model.visible && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                      Model
                    </label>
                    <div className="space-y-1.5">
                      <Select
                        value={hasValidSelectedModel ? settings.model : undefined}
                        onValueChange={(value) => updateSettings('model', value)}
                        onOpenChange={(open) => {
                          if (open) {
                            void loadModelOptions()
                          }
                        }}
                        disabled={
                          isGenerating ||
                          isLoadingModels ||
                          !canOpenModelSelect ||
                          !adminConfig.fields.model.enabled
                        }
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={modelPlaceholder} />
                        </SelectTrigger>
                        <SelectContent>
                          {modelOptions.map((model) => (
                            <SelectItem key={model.value} value={model.value}>
                              {model.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {modelLoadError && (
                        <p className="text-xs leading-5 text-destructive">
                          {modelLoadError}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {adminConfig.fields.apiKey.visible && (
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                      <Key className="size-3.5" />
                      API Key
                    </label>
                    <div className="relative">
                      <Input
                        type={showApiKey ? 'text' : 'password'}
                        value={settings.apiKey}
                        onChange={(event) => updateSettings('apiKey', event.target.value)}
                        placeholder="sk-... / AIza..."
                        disabled={isGenerating || !adminConfig.fields.apiKey.enabled}
                        className="pr-11"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((current) => !current)}
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground transition-colors hover:text-foreground"
                        aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                      >
                        {showApiKey ? (
                          <EyeOff className="size-4" />
                        ) : (
                          <Eye className="size-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="my-5 border-t border-border" />
            </>
          )}

          {showImageControls && (
            <>
              <div className="space-y-3">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                  画面参数
                </span>

                {adminConfig.fields.aspectRatio.visible && (
                  <div className="grid grid-cols-5 gap-1.5">
                    {ASPECT_RATIO_OPTIONS.map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => updateSettings('aspectRatio', option.value)}
                        disabled={isGenerating || !adminConfig.fields.aspectRatio.enabled}
                        className={`rounded-xl border px-0 py-2 text-center text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                          settings.aspectRatio === option.value
                            ? 'border-foreground bg-foreground text-background'
                            : 'border-input bg-background text-foreground hover:bg-accent'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                )}

                {(showResolutionControl || showImageCountControl) && (
                  <div
                    className={`grid gap-3 ${
                      showResolutionControl && showImageCountControl
                        ? 'sm:grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    {showResolutionControl && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                          分辨率
                        </label>
                        <Select
                          value={settings.resolution}
                          onValueChange={(value) =>
                            updateSettings('resolution', value as StoredImageSettings['resolution'])
                          }
                          disabled={isGenerating || !adminConfig.fields.resolution.enabled}
                        >
                          <SelectTrigger className="w-full">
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
                    )}

                    {showImageCountControl && (
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                            数量
                          </label>
                          <Select
                            value={settings.imageCount}
                            onValueChange={(value) =>
                              updateSettings('imageCount', value as StoredImageSettings['imageCount'])
                            }
                            disabled={isGenerating || !adminConfig.fields.imageCount.enabled}
                          >
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="选择数量" />
                            </SelectTrigger>
                            <SelectContent>
                              {imageCountOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                  {option.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                  </div>
                )}

                {(showQualityControl || showResponseFormatControl) && (
                  <div
                    className={`grid gap-3 ${
                      showQualityControl && showResponseFormatControl
                        ? 'sm:grid-cols-2'
                        : 'grid-cols-1'
                    }`}
                  >
                    {showQualityControl && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                          图片质量
                        </label>
                        <Select
                          value={settings.quality}
                          onValueChange={(value) =>
                            updateSettings(
                              'quality',
                              value as StoredImageSettings['quality'],
                            )
                          }
                          disabled={isGenerating || !adminConfig.fields.quality.enabled}
                        >
                          <SelectTrigger className="w-full">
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
                    )}

                    {showResponseFormatControl && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                          返回格式
                        </label>
                        <Select
                          value={settings.responseFormat}
                          onValueChange={(value) =>
                            updateSettings(
                              'responseFormat',
                              value as StoredImageSettings['responseFormat'],
                            )
                          }
                          disabled={
                            isGenerating || !adminConfig.fields.responseFormat.enabled
                          }
                        >
                          <SelectTrigger className="w-full">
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
                    )}
                  </div>
                )}
              </div>

              <div className="my-5 border-t border-border" />
            </>
          )}

          {showReferenceImageUploader && (
            <>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                    参考图
                  </label>
                  <span className="text-xs text-muted-foreground">
                    {referenceImages.length}/{MAX_REFERENCE_IMAGE_COUNT}
                  </span>
                </div>

                <input
                  ref={referenceInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleReferenceFilesChange}
                />

                <button
                  type="button"
                  onClick={() => referenceInputRef.current?.click()}
                  disabled={
                    isGenerating ||
                    !adminConfig.fields.referenceImages.enabled ||
                    referenceImages.length >= MAX_REFERENCE_IMAGE_COUNT
                  }
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-border/80 bg-background/70 px-4 py-4 text-sm font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
                >
                  <Upload className="size-4" />
                  上传参考图
                </button>

                {referenceImages.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2">
                    {referenceImages.map((image, index) => (
                      <div
                        key={`${image.name}-${index}`}
                        className="relative overflow-hidden rounded-2xl border border-border/80 bg-background"
                      >
                        <Image
                          src={image.previewUrl}
                          alt={image.name}
                          width={320}
                          height={192}
                          unoptimized
                          className="h-24 w-full object-cover"
                        />
                        <div className="flex items-center justify-between gap-2 px-3 py-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-foreground">
                              {image.name}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {Math.max(1, Math.round(image.sizeBytes / 1024))} KB
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeReferenceImage(index)}
                            className="rounded-full p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            aria-label={`移除参考图 ${image.name}`}
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-2xl border border-border/80 bg-background/70 px-4 py-3 text-xs leading-5 text-muted-foreground">
                    编辑模式会把上传的参考图一并发送到 `images/edits`，并自动兼容
                    `image[]` / `image` 字段名。
                  </p>
                )}
              </div>

              <div className="my-5 border-t border-border" />
            </>
          )}

          {adminConfig.fields.prompt.visible && (
            <div className="flex flex-1 flex-col gap-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="image-prompt"
                  className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground"
                >
                  Prompt
                </label>
                {adminConfig.features.examplePrompt && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextIndex = (safeExampleIndex + 1) % examplePrompts.length
                      latestPromptRef.current = examplePrompts[nextIndex]
                      setPrompt(examplePrompts[nextIndex])
                      setExampleIndex(nextIndex)
                    }}
                    disabled={isGenerating || !adminConfig.fields.prompt.enabled}
                    className="inline-flex items-center gap-1 rounded-full border border-input px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                  >
                    <Dices className="size-3" />
                    换个示例
                  </button>
                )}
              </div>
              <Textarea
                id="image-prompt"
                value={prompt}
                onChange={(event) => {
                  latestPromptRef.current = event.target.value
                  setPrompt(event.target.value)
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  settings.mode === 'edit'
                    ? '描述你希望保留什么，再说明要新增、替换或修正的内容。'
                    : '描述你要生成的图片内容、镜头、材质、情绪、构图与风格。'
                }
                disabled={isGenerating || !adminConfig.fields.prompt.enabled}
                className="min-h-[180px] flex-1 resize-none text-sm leading-7"
              />
              <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span>⌘ / Ctrl + Enter 可直接生成</span>
                {adminConfig.features.copyPrompt && (
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-1 transition-colors hover:bg-accent hover:text-foreground"
                  >
                    {copiedPrompt ? (
                      <>
                        <Check className="size-3.5" />
                        已复制
                      </>
                    ) : (
                      <>
                        <Copy className="size-3.5" />
                        复制提示词
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-border p-4">
          <Button
            onClick={handleGenerate}
            size="lg"
            className="w-full"
            disabled={
              isGenerating ||
              !prompt.trim() ||
              !settings.baseUrl.trim() ||
              !settings.apiKey.trim() ||
              !settings.model.trim() ||
              (settings.mode === 'edit' && referenceImages.length === 0) ||
              !canSubmitWithModel
            }
          >
            {isGenerating ? (
              <>
                <Loader2 className="animate-spin" />
                {Math.min(progress, 99)}% {settings.mode === 'edit' ? '正在编辑' : '正在生图'}
              </>
            ) : (
              <>
                <Sparkles />
                {submitLabel}
              </>
            )}
          </Button>
        </div>
      </aside>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex items-center gap-1 rounded-full border border-border bg-muted/60 p-1">
            {visibleTabs.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
                  resolvedActiveTab === tab
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {tab === 'preview' ? '预览' : '调试'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {adminConfig.features.protocolBadge && (
              <Badge variant="outline" className="rounded-full px-2.5 py-1">
                {settings.protocol === 'openai' ? 'OpenAI 协议' : 'Gemini 协议'}
              </Badge>
            )}
            <Badge variant="outline" className="rounded-full px-2.5 py-1">
              {settings.mode === 'edit' ? '参考图编辑' : '生成新图'}
            </Badge>
            {adminConfig.features.modelBadge && (
              <Badge variant="outline" className="rounded-full px-2.5 py-1">
                {canSubmitWithModel ? settings.model : '未选择模型'}
              </Badge>
            )}
            {result && adminConfig.features.imageCountBadge && (
              <Badge variant="outline" className="rounded-full px-2.5 py-1">
                {result.provider.imageCountReturned} 张
              </Badge>
            )}
            {imageDimensions && adminConfig.features.imageSizeBadge && (
              <Badge variant="outline" className="rounded-full px-2.5 py-1">
                {imageDimensions.width} × {imageDimensions.height}
              </Badge>
            )}
            {adminConfig.features.download && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleDownload}
                disabled={!selectedImage}
              >
                <Download className="size-3.5" />
                下载图片
              </Button>
            )}
          </div>
        </div>

        <div className="relative min-h-0 flex-1 overflow-hidden">
          {resolvedActiveTab === 'preview' ? (
            <div className="absolute inset-0">
              {isGenerating ? (
                <div className="relative flex h-full items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_top,#ffe3b7,transparent_30%),radial-gradient(circle_at_right,#d6d4ff,transparent_28%),linear-gradient(180deg,#f8f4ec_0%,#f2efe8_100%)] dark:bg-[radial-gradient(circle_at_top,#3b2c17,transparent_30%),radial-gradient(circle_at_right,#25224a,transparent_28%),linear-gradient(180deg,#17171d_0%,#121218_100%)]">
                  <div className="absolute inset-x-0 top-0 h-1 bg-border/60">
                    <div
                      className="h-full bg-foreground transition-[width] duration-300 ease-out"
                      style={{ width: `${Math.min(progress, 99)}%` }}
                    />
                  </div>
                  <div className="relative z-10 mx-auto flex max-w-xl flex-col items-center px-6 text-center">
                    <div className="relative mb-6 flex size-24 items-center justify-center rounded-[2rem] border border-white/40 bg-white/60 shadow-lg shadow-black/5 backdrop-blur dark:border-white/10 dark:bg-white/5">
                      <Loader2 className="size-9 animate-spin text-foreground" />
                      <div className="absolute inset-2 rounded-[1.4rem] border border-dashed border-border/80" />
                    </div>
                    <p className="text-lg font-semibold text-foreground">
                      {settings.mode === 'edit' ? '正在处理参考图' : '正在生成图片'}
                    </p>
                    <div className="mt-6 flex items-center gap-2 text-sm text-muted-foreground">
                      <span className="font-mono text-foreground">{Math.min(progress, 99)}%</span>
                      <span>·</span>
                      <span>
                        {phase === 'preparing'
                          ? '正在整理请求参数'
                          : settings.mode === 'edit'
                            ? '正在等待编辑结果返回'
                            : '正在等待图片返回'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : result && selectedImage ? (
                <div className="flex h-full flex-col">
                  {result.textResponse && adminConfig.features.modelText && (
                    <div className="border-b border-border bg-muted/60 px-4 py-2.5 text-sm text-muted-foreground">
                      <span className="font-medium text-foreground">模型附带文本：</span>
                      {result.textResponse}
                    </div>
                  )}
                  {result.warnings.length > 0 && (
                    <div className="border-b border-amber-500/30 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-100">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="mt-0.5 size-4 shrink-0" />
                        <div className="space-y-1">
                          {result.warnings.map((warning) => (
                            <p key={warning}>{warning}</p>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                  <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[linear-gradient(45deg,rgba(16,16,16,0.04)_25%,transparent_25%),linear-gradient(-45deg,rgba(16,16,16,0.04)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,rgba(16,16,16,0.04)_75%),linear-gradient(-45deg,transparent_75%,rgba(16,16,16,0.04)_75%),linear-gradient(180deg,#faf8f3_0%,#f6f3ee_100%)] bg-[length:24px_24px] bg-[position:0_0,0_12px,12px_-12px,-12px_0px,0_0] px-4 dark:bg-[linear-gradient(45deg,rgba(255,255,255,0.05)_25%,transparent_25%),linear-gradient(-45deg,rgba(255,255,255,0.05)_25%,transparent_25%),linear-gradient(45deg,transparent_75%,rgba(255,255,255,0.05)_75%),linear-gradient(-45deg,transparent_75%,rgba(255,255,255,0.05)_75%),linear-gradient(180deg,#15151c_0%,#111118_100%)]">
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.55),transparent_28%)] dark:bg-[radial-gradient(circle_at_top,rgba(255,255,255,0.08),transparent_28%)]" />
                    <div className="relative mx-auto my-4 w-full max-w-[760px] overflow-hidden rounded-[28px] border border-border/80 bg-card p-3 shadow-2xl shadow-black/10 md:my-8 md:p-4">
                      <Image
                        src={selectedImage.imageDataUrl}
                        alt={`${result.prompt} - 第 ${selectedImageIndex + 1} 张`}
                        width={1600}
                        height={1600}
                        unoptimized
                        className="max-h-[72vh] h-auto w-full min-w-[260px] rounded-[20px] object-contain"
                        onLoad={(event) => {
                          const target = event.target as HTMLImageElement
                          setImageDimensions({
                            width: target.naturalWidth,
                            height: target.naturalHeight,
                          })
                        }}
                      />
                    </div>
                  </div>
                  {result.images.length > 1 && adminConfig.features.thumbnails && (
                    <div className="border-t border-border bg-card/70 px-4 py-3">
                      <div className="flex gap-3 overflow-x-auto pb-1">
                        {result.images.map((image, index) => (
                          <button
                            key={`${result.generatedAt}-${index}`}
                            type="button"
                            onClick={() => {
                              setSelectedImageIndex(index)
                              setImageDimensions(null)
                            }}
                            className={`shrink-0 overflow-hidden rounded-2xl border p-1.5 text-center transition-colors ${
                              index === selectedImageIndex
                                ? 'border-foreground bg-background'
                                : 'border-border bg-background/70 hover:bg-accent'
                            }`}
                          >
                            <Image
                              src={image.imageDataUrl}
                              alt={`缩略图 ${index + 1}`}
                              width={80}
                              height={80}
                              unoptimized
                              className="h-20 w-20 rounded-xl object-cover"
                            />
                            <span className="mt-2 block text-xs font-medium text-foreground">
                              第 {index + 1} 张
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : error ? (
                <div className="flex h-full items-center justify-center px-6">
                  <div className="max-w-md rounded-[28px] border border-destructive/20 bg-background p-8 text-center shadow-lg">
                    <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-destructive/10">
                      <AlertCircle className="size-6 text-destructive" />
                    </div>
                    <p className="mt-4 text-lg font-semibold text-foreground">处理失败</p>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {error}
                    </p>
                    <Button
                      variant="outline"
                      onClick={handleGenerate}
                      className="mt-5"
                    >
                      再试一次
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex h-full items-center justify-center px-6">
                  <div className="relative max-w-xl overflow-hidden rounded-[32px] border border-border bg-[radial-gradient(circle_at_top_left,#fff4da,transparent_26%),radial-gradient(circle_at_bottom_right,#dce3ff,transparent_28%),linear-gradient(180deg,#ffffff_0%,#faf7f1_100%)] p-8 text-center shadow-xl shadow-black/5 dark:bg-[radial-gradient(circle_at_top_left,#332713,transparent_26%),radial-gradient(circle_at_bottom_right,#202544,transparent_28%),linear-gradient(180deg,#16161c_0%,#111117_100%)]">
                    <div className="mx-auto flex size-16 items-center justify-center rounded-[22px] border border-border/80 bg-background/80 shadow-sm backdrop-blur">
                      <ImageGlyph className="size-7 text-foreground" />
                    </div>
                    <p className="mt-5 text-xl font-semibold text-foreground">
                      还没有图片
                    </p>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {settings.mode === 'edit'
                        ? '上传参考图并写好修改说明后开始编辑。'
                        : '输入提示词后点击生成。'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          ) : adminConfig.features.detailsTab ? (
            <div className="absolute inset-0 overflow-auto bg-muted/30">
              {result || lastDiagnostics ? (
                <pre className="min-h-full p-5 text-sm leading-7 text-foreground">
                  <code className="whitespace-pre-wrap break-words font-mono">
                    {detailsContent}
                  </code>
                </pre>
              ) : (
                <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
                  生成或编辑后，这里会显示请求诊断与返回信息。
                </div>
              )}
            </div>
          ) : null}
        </div>
      </main>
    </div>
  )
}
