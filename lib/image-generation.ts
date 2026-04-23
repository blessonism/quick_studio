import { z } from 'zod'

export const IMAGE_SETTINGS_STORAGE_KEY = 'quick-studio.image-settings.v1'

export const PROTOCOL_OPTIONS = [
  {
    value: 'openai',
    label: 'OpenAI 协议',
    description: '适配 /images/generations 风格的第三方中转接口',
    placeholderBaseUrl: 'https://your-relay.example.com/v1',
    defaultBaseUrl: 'https://api.edom37.online',
    defaultModel: 'gpt-image-1',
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

export type ProviderProtocol = (typeof PROTOCOL_OPTIONS)[number]['value']
export type AspectRatio = (typeof ASPECT_RATIO_OPTIONS)[number]['value']
export type ResolutionTier = (typeof RESOLUTION_OPTIONS)[number]['value']
export type ImageCount = (typeof IMAGE_COUNT_OPTIONS)[number]['value']

export interface StoredImageSettings {
  protocol: ProviderProtocol
  baseUrl: string
  apiKey: string
  model: string
  aspectRatio: AspectRatio
  resolution: ResolutionTier
  imageCount: ImageCount
}

export const DEFAULT_IMAGE_SETTINGS: StoredImageSettings = {
  protocol: 'openai',
  baseUrl: PROTOCOL_OPTIONS[0].defaultBaseUrl,
  apiKey: '',
  model: PROTOCOL_OPTIONS[0].defaultModel,
  aspectRatio: '1:1',
  resolution: '1K',
  imageCount: '1',
}

export const imageGenerationRequestSchema = z.object({
  protocol: z.enum(['openai', 'gemini']),
  baseUrl: z.string().trim().url('请输入完整的 Base URL'),
  apiKey: z.string().trim().min(1, '请输入 API Key'),
  model: z.string().trim().min(1, '请输入模型名称'),
  prompt: z.string().trim().min(1, '请输入提示词').max(4000, '提示词过长'),
  aspectRatio: z.enum(['1:1', '16:9', '4:3', '9:16', '3:4']),
  resolution: z.enum(['1K', '2K', '4K']),
  imageCount: z.enum(['1', '2', '3', '4']).default('1'),
})

export type ImageGenerationRequest = z.infer<typeof imageGenerationRequestSchema>
export const storedImageSettingsSchema = imageGenerationRequestSchema.omit({
  prompt: true,
})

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
}

export interface GeneratedImageResult {
  images: GeneratedImageAsset[]
  provider: {
    protocol: ProviderProtocol
    endpoint: string
    model: string
    aspectRatio: AspectRatio
    resolution: ResolutionTier
    resolvedSize: string
    imageCountRequested: number
    imageCountReturned: number
  }
  prompt: string
  textResponse: string | null
  generatedAt: string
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

export function joinApiUrl(baseUrl: string, path: string) {
  return new URL(path.replace(/^\//, ''), ensureTrailingSlash(baseUrl)).toString()
}

export function getProtocolPreset(protocol: ProviderProtocol) {
  return PROTOCOL_OPTIONS.find((item) => item.value === protocol) ?? PROTOCOL_OPTIONS[0]
}
