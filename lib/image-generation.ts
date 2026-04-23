import { z } from 'zod'

export const IMAGE_SETTINGS_STORAGE_KEY = 'quick-studio.image-settings.v2'
export const LEGACY_IMAGE_SETTINGS_STORAGE_KEY = 'quick-studio.image-settings.v1'
export const MAX_REFERENCE_IMAGE_COUNT = 4
export const MAX_REFERENCE_IMAGE_SIZE_BYTES = 8 * 1024 * 1024
export const MAX_REFERENCE_IMAGE_TOTAL_BYTES = 24 * 1024 * 1024

export const PROTOCOL_OPTIONS = [
  {
    value: 'openai',
    label: 'OpenAI 协议',
    description: '适配 /images/generations 与 /images/edits 风格的第三方中转接口',
    placeholderBaseUrl: 'https://your-relay.example.com/v1',
    defaultBaseUrl: 'https://api.edom37.online',
    defaultModel: 'gpt-image-2',
  },
  {
    value: 'gemini',
    label: 'Gemini 协议',
    description: '适配 models/*:generateContent 风格的第三方中转接口',
    placeholderBaseUrl: 'https://your-relay.example.com/v1beta',
    defaultBaseUrl: 'https://api.edom37.online',
    defaultModel: 'gemini-3.1-flash-image-preview',
  },
] as const

export const IMAGE_MODE_OPTIONS = [
  { value: 'generate', label: '生成新图' },
  { value: 'edit', label: '参考图编辑' },
] as const

export const ASPECT_RATIO_OPTIONS = [
  { value: '1:1', label: '1:1' },
  { value: '16:9', label: '16:9' },
  { value: '4:3', label: '4:3' },
  { value: '9:16', label: '9:16' },
  { value: '3:4', label: '3:4' },
] as const

export const RESOLUTION_OPTIONS = [
  { value: '1K', label: '1K' },
  { value: '2K', label: '2K' },
  { value: '4K', label: '4K' },
] as const

export const IMAGE_COUNT_OPTIONS = [
  { value: '1', label: '1 张' },
  { value: '2', label: '2 张' },
  { value: '3', label: '3 张' },
  { value: '4', label: '4 张' },
] as const

export const IMAGE_QUALITY_OPTIONS = [
  { value: 'standard', label: '标准质量' },
  { value: 'hd', label: '高清质量' },
] as const

export const IMAGE_RESPONSE_FORMAT_OPTIONS = [
  { value: 'b64_json', label: 'Base64' },
  { value: 'url', label: 'URL' },
] as const

export const EDIT_FILE_FIELD_OPTIONS = [
  { value: 'auto', label: '自动兼容' },
  { value: 'image[]', label: 'image[]' },
  { value: 'image', label: 'image' },
] as const

export const BUILTIN_EXAMPLE_PROMPTS = [
  '电影感夜雨街头，一位穿亮黄色雨衣的女孩站在霓虹灯牌下，镜头微微低角度，湿润地面有丰富倒影。',
  '高级香水广告海报，透明玻璃瓶中有漂浮的粉色樱花花瓣，棚拍光线，极简奢侈品构图。',
  '一间未来感建筑工作室，桌上堆满模型与草图，晨光斜照进来，写实摄影风格。',
  '复古日漫海报，一只戴飞行员护目镜的柴犬驾驶小型飞艇穿过云海，鲜艳但克制的配色。',
  '电商主图风格的咖啡机产品照，米白色机身，柔和阴影，干净背景，细节清晰。',
] as const

export type ProviderProtocol = (typeof PROTOCOL_OPTIONS)[number]['value']
export type ImageTaskMode = (typeof IMAGE_MODE_OPTIONS)[number]['value']
export type AspectRatio = (typeof ASPECT_RATIO_OPTIONS)[number]['value']
export type ResolutionTier = (typeof RESOLUTION_OPTIONS)[number]['value']
export type ImageCount = (typeof IMAGE_COUNT_OPTIONS)[number]['value']
export type ImageQuality = (typeof IMAGE_QUALITY_OPTIONS)[number]['value']
export type ImageResponseFormat =
  (typeof IMAGE_RESPONSE_FORMAT_OPTIONS)[number]['value']
export type EditFileFieldStrategy =
  (typeof EDIT_FILE_FIELD_OPTIONS)[number]['value']

export interface StoredImageSettings {
  protocol: ProviderProtocol
  mode: ImageTaskMode
  baseUrl: string
  apiKey: string
  model: string
  aspectRatio: AspectRatio
  resolution: ResolutionTier
  imageCount: ImageCount
  quality: ImageQuality
  responseFormat: ImageResponseFormat
}

const storedImageSettingsObjectSchema = z.object({
  protocol: z.enum(['openai', 'gemini']).default('openai'),
  mode: z.enum(['generate', 'edit']).default('generate'),
  baseUrl: z.string().default(PROTOCOL_OPTIONS[0].defaultBaseUrl),
  apiKey: z.string().default(''),
  model: z.string().default(PROTOCOL_OPTIONS[0].defaultModel),
  aspectRatio: z.enum(['1:1', '16:9', '4:3', '9:16', '3:4']).default('1:1'),
  resolution: z.enum(['1K', '2K', '4K']).default('1K'),
  imageCount: z.enum(['1', '2', '3', '4']).default('1'),
  quality: z.enum(['standard', 'hd']).default('standard'),
  responseFormat: z.enum(['b64_json', 'url']).default('b64_json'),
})

export const DEFAULT_IMAGE_SETTINGS: StoredImageSettings =
  storedImageSettingsObjectSchema.parse({})

export const storedImageSettingsSchema = storedImageSettingsObjectSchema

export const imageTaskFormSchema = storedImageSettingsObjectSchema
  .extend({
    prompt: z.string().trim().min(1, '请输入提示词').max(4000, '提示词过长'),
    editFieldName: z.enum(['auto', 'image[]', 'image']).default('auto'),
  })
  .superRefine((value, ctx) => {
    if (value.mode === 'edit' && value.protocol !== 'openai') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: '图片编辑目前仅支持 OpenAI 协议',
        path: ['mode'],
      })
    }
  })

export type ImageTaskForm = z.infer<typeof imageTaskFormSchema>

export const modelListRequestSchema = z.object({
  protocol: z.enum(['openai', 'gemini']),
  baseUrl: z.string().trim().url('请输入完整的 Base URL'),
  apiKey: z.string().trim().min(1, '请输入 API Key'),
})

export type ModelListRequest = z.infer<typeof modelListRequestSchema>

export interface ModelOption {
  value: string
  label: string
}

export interface GeneratedImageAsset {
  imageDataUrl: string
  mimeType: string
  revisedPrompt: string | null
  sourceType: 'b64_json' | 'url'
}

export interface ImageRequestAttempt {
  fileFieldName: string | null
  httpStatus: number
  ok: boolean
  responsePreview: string
}

export interface ImageTaskDiagnostics {
  requestMode: ImageTaskMode
  endpoint: string
  requestSummary: {
    quality: ImageQuality
    responseFormat: ImageResponseFormat
    imageCount: number
    referenceImageCount: number
  }
  attempts: ImageRequestAttempt[]
}

export interface GeneratedImageResult {
  images: GeneratedImageAsset[]
  warnings: string[]
  provider: {
    protocol: ProviderProtocol
    mode: ImageTaskMode
    endpoint: string
    model: string
    aspectRatio: AspectRatio
    resolution: ResolutionTier
    resolvedSize: string
    quality: ImageQuality
    responseFormat: ImageResponseFormat
    imageCountRequested: number
    imageCountReturned: number
    referenceImageCount: number
    successfulFileFieldName: string | null
  }
  prompt: string
  textResponse: string | null
  generatedAt: string
  diagnostics: ImageTaskDiagnostics
}

const OPENAI_SIZE_MAP: Record<AspectRatio, Record<ResolutionTier, string>> = {
  '1:1': {
    '1K': '1024x1024',
    '2K': '2048x2048',
    '4K': '2880x2880',
  },
  '16:9': {
    '1K': '1536x864',
    '2K': '2048x1152',
    '4K': '3840x2160',
  },
  '4:3': {
    '1K': '1280x960',
    '2K': '2048x1536',
    '4K': '3264x2448',
  },
  '9:16': {
    '1K': '864x1536',
    '2K': '1152x2048',
    '4K': '2160x3840',
  },
  '3:4': {
    '1K': '960x1280',
    '2K': '1536x2048',
    '4K': '2400x3200',
  },
}

export function resolveOpenAiSize(
  aspectRatio: AspectRatio,
  resolution: ResolutionTier,
) {
  return OPENAI_SIZE_MAP[aspectRatio][resolution]
}

export function ensureTrailingSlash(value: string) {
  return value.endsWith('/') ? value : `${value}/`
}

export function formatFileSize(sizeBytes: number) {
  const sizeInMb = sizeBytes / (1024 * 1024)
  return `${sizeInMb >= 10 ? Math.round(sizeInMb) : sizeInMb.toFixed(1)} MB`
}

export function normalizeApiBaseUrl(
  baseUrl: string,
  protocol: ProviderProtocol,
) {
  const url = new URL(baseUrl)
  const normalizedPath = url.pathname.replace(/\/+$/, '')

  if (!normalizedPath) {
    url.pathname = protocol === 'gemini' ? '/v1beta/' : '/v1/'
  } else {
    url.pathname = `${normalizedPath}/`
  }

  url.search = ''
  url.hash = ''

  return url.toString()
}

export function joinApiUrl(
  baseUrl: string,
  path: string,
  protocol?: ProviderProtocol,
) {
  const normalizedBaseUrl = protocol
    ? normalizeApiBaseUrl(baseUrl, protocol)
    : ensureTrailingSlash(baseUrl)

  return new URL(path.replace(/^\//, ''), normalizedBaseUrl).toString()
}

export function getProtocolPreset(protocol: ProviderProtocol) {
  return PROTOCOL_OPTIONS.find((item) => item.value === protocol) ?? PROTOCOL_OPTIONS[0]
}

function normalizeModelId(model: string) {
  return model.trim().toLowerCase()
}

export function getImageCountLimit(
  protocol: ProviderProtocol,
  model: string,
) {
  if (protocol === 'gemini') {
    return 1
  }

  const normalizedModel = normalizeModelId(model)
  if (normalizedModel.startsWith('dall-e-3')) {
    return 1
  }

  return 4
}

export function clampImageCount(
  imageCount: ImageCount,
  protocol: ProviderProtocol,
  model: string,
): ImageCount {
  const limit = getImageCountLimit(protocol, model)
  return String(Math.min(Number(imageCount), limit)) as ImageCount
}
