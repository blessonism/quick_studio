import { z } from 'zod'

import {
  type AspectRatio,
  type ImageCount,
  type ProviderProtocol,
  type ResolutionTier,
} from '@/lib/image-generation'

export const ADMIN_CONFIG_API_PATH = '/api/admin-config'

const fieldControlSchema = z.object({
  visible: z.boolean(),
  enabled: z.boolean(),
})

export const ADMIN_FIELD_OPTIONS = [
  { key: 'protocol', label: '协议切换', description: '控制协议按钮是否显示和可切换' },
  { key: 'baseUrl', label: 'Base URL', description: '控制中转地址输入' },
  { key: 'apiKey', label: 'API Key', description: '控制密钥输入' },
  { key: 'model', label: 'Model', description: '控制模型下拉' },
  { key: 'aspectRatio', label: '画幅比例', description: '控制比例按钮组' },
  { key: 'resolution', label: '分辨率', description: '控制分辨率选择' },
  { key: 'imageCount', label: '生成数量', description: '控制多图数量选择' },
  { key: 'prompt', label: 'Prompt', description: '控制提示词输入区' },
] as const

export const ADMIN_FEATURE_OPTIONS = [
  { key: 'detailsTab', label: '调试面板', description: '是否显示右侧调试页签' },
  { key: 'download', label: '下载按钮', description: '是否允许下载结果图片' },
  { key: 'thumbnails', label: '缩略图切换', description: '多图结果时是否显示缩略图' },
  { key: 'modelText', label: '模型附带文本', description: '是否展示模型返回的附加文本' },
  { key: 'imageSizeBadge', label: '尺寸徽标', description: '是否显示宽高尺寸徽标' },
  { key: 'protocolBadge', label: '协议徽标', description: '是否显示当前协议徽标' },
  { key: 'modelBadge', label: '模型徽标', description: '是否显示当前模型徽标' },
  { key: 'imageCountBadge', label: '数量徽标', description: '是否显示生成数量徽标' },
  { key: 'examplePrompt', label: '示例提示词', description: '是否显示换个示例按钮' },
  { key: 'copyPrompt', label: '复制提示词', description: '是否显示复制提示词按钮' },
] as const

export type AdminFieldKey = (typeof ADMIN_FIELD_OPTIONS)[number]['key']
export type AdminFeatureKey = (typeof ADMIN_FEATURE_OPTIONS)[number]['key']

export interface AdminConfig {
  fields: Record<AdminFieldKey, { visible: boolean; enabled: boolean }>
  protocols: Record<ProviderProtocol, boolean>
  features: Record<AdminFeatureKey, boolean>
  defaults: {
    protocol: ProviderProtocol
    baseUrl: string
    apiKey: string
    model: string
    aspectRatio: AspectRatio
    resolution: ResolutionTier
    imageCount: ImageCount
    prompt: string
  }
}

export const DEFAULT_ADMIN_CONFIG: AdminConfig = {
  fields: {
    protocol: { visible: true, enabled: true },
    baseUrl: { visible: true, enabled: true },
    apiKey: { visible: true, enabled: true },
    model: { visible: true, enabled: true },
    aspectRatio: { visible: true, enabled: true },
    resolution: { visible: true, enabled: true },
    imageCount: { visible: true, enabled: true },
    prompt: { visible: true, enabled: true },
  },
  protocols: {
    openai: true,
    gemini: true,
  },
  features: {
    detailsTab: true,
    download: true,
    thumbnails: true,
    modelText: true,
    imageSizeBadge: true,
    protocolBadge: true,
    modelBadge: true,
    imageCountBadge: true,
    examplePrompt: true,
    copyPrompt: true,
  },
  defaults: {
    protocol: 'openai',
    baseUrl: '',
    apiKey: '',
    model: '',
    aspectRatio: '1:1',
    resolution: '1K',
    imageCount: '1',
    prompt: '',
  },
}

export const adminConfigSchema: z.ZodType<AdminConfig> = z.object({
  fields: z.object({
    protocol: fieldControlSchema,
    baseUrl: fieldControlSchema,
    apiKey: fieldControlSchema,
    model: fieldControlSchema,
    aspectRatio: fieldControlSchema,
    resolution: fieldControlSchema,
    imageCount: fieldControlSchema,
    prompt: fieldControlSchema,
  }),
  protocols: z.object({
    openai: z.boolean(),
    gemini: z.boolean(),
  }),
  features: z.object({
    detailsTab: z.boolean(),
    download: z.boolean(),
    thumbnails: z.boolean(),
    modelText: z.boolean(),
    imageSizeBadge: z.boolean(),
    protocolBadge: z.boolean(),
    modelBadge: z.boolean(),
    imageCountBadge: z.boolean(),
    examplePrompt: z.boolean(),
    copyPrompt: z.boolean(),
  }),
  defaults: z.object({
    protocol: z.enum(['openai', 'gemini']),
    baseUrl: z.string(),
    apiKey: z.string(),
    model: z.string(),
    aspectRatio: z.enum(['1:1', '16:9', '4:3', '9:16', '3:4']),
    resolution: z.enum(['1K', '2K', '4K']),
    imageCount: z.enum(['1', '2', '3', '4']),
    prompt: z.string(),
  }),
})

export function parseAdminConfig(value: unknown) {
  const parsed = adminConfigSchema.safeParse(value)
  return parsed.success ? parsed.data : DEFAULT_ADMIN_CONFIG
}

export function getEnabledProtocols(config: AdminConfig): ProviderProtocol[] {
  const protocols = (Object.entries(config.protocols) as Array<
    [ProviderProtocol, boolean]
  >)
    .filter(([, enabled]) => enabled)
    .map(([protocol]) => protocol)

  return protocols.length > 0 ? protocols : (['openai'] as ProviderProtocol[])
}
