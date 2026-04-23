import {
  type ModelListRequest,
  joinApiUrl,
  modelListRequestSchema,
} from '@/lib/image-generation'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

function jsonError(message: string, status = 400) {
  return Response.json({ error: message }, { status })
}

function extractErrorMessage(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== 'object') return fallback

  if ('error' in payload) {
    const error = payload.error
    if (typeof error === 'string') return error
    if (error && typeof error === 'object') {
      if ('message' in error && typeof error.message === 'string') {
        return error.message
      }
      if ('status' in error && typeof error.status === 'string') {
        return error.status
      }
    }
  }

  if ('message' in payload && typeof payload.message === 'string') {
    return payload.message
  }

  return fallback
}

function uniqueModelOptions<T extends { value: string; label: string }>(models: T[]) {
  const seen = new Set<string>()

  return models.filter((item) => {
    if (!item.value || seen.has(item.value)) return false
    seen.add(item.value)
    return true
  })
}

async function listOpenAiModels(input: ModelListRequest) {
  const endpoint = joinApiUrl(input.baseUrl, 'models')
  const response = await fetch(endpoint, {
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
    },
    cache: 'no-store',
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(
      extractErrorMessage(payload, `OpenAI 协议模型列表获取失败（${response.status}）`),
    )
  }

  const models = Array.isArray(payload?.data)
    ? payload.data
        .map((item: any) => {
          const value = typeof item?.id === 'string' ? item.id.trim() : ''
          return value ? { value, label: value } : null
        })
        .filter(
          (item: { value: string; label: string } | null): item is {
            value: string
            label: string
          } => Boolean(item),
        )
    : []

  return {
    endpoint,
    models: uniqueModelOptions(models),
  }
}

function normalizeGeminiModelValue(model: any) {
  if (typeof model?.baseModelId === 'string' && model.baseModelId.trim()) {
    return model.baseModelId.trim()
  }

  if (typeof model?.name === 'string' && model.name.trim()) {
    return model.name.replace(/^models\//, '').trim()
  }

  return ''
}

function supportsGeminiGenerateContent(model: any) {
  const methods = Array.isArray(model?.supportedGenerationMethods)
    ? model.supportedGenerationMethods
    : Array.isArray(model?.supported_actions)
      ? model.supported_actions
      : []

  return methods.some((method: unknown) => method === 'generateContent')
}

async function listGeminiModels(input: ModelListRequest) {
  const endpointUrl = new URL(joinApiUrl(input.baseUrl, 'models'))
  endpointUrl.searchParams.set('pageSize', '1000')

  const response = await fetch(endpointUrl, {
    headers: {
      'x-goog-api-key': input.apiKey,
    },
    cache: 'no-store',
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(
      extractErrorMessage(payload, `Gemini 协议模型列表获取失败（${response.status}）`),
    )
  }

  const models = Array.isArray(payload?.models)
    ? payload.models
        .filter(supportsGeminiGenerateContent)
        .map((item: any) => {
          const value = normalizeGeminiModelValue(item)
          if (!value) return null

          const displayName =
            typeof item?.displayName === 'string' ? item.displayName.trim() : ''

          return {
            value,
            label: displayName ? `${displayName} (${value})` : value,
          }
        })
        .filter(
          (item: { value: string; label: string } | null): item is {
            value: string
            label: string
          } => Boolean(item),
        )
    : []

  return {
    endpoint: endpointUrl.toString(),
    models: uniqueModelOptions(models),
  }
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const parsed = modelListRequestSchema.safeParse(body)

  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? '请求参数不合法')
  }

  try {
    const result =
      parsed.data.protocol === 'openai'
        ? await listOpenAiModels(parsed.data)
        : await listGeminiModels(parsed.data)

    return Response.json({
      protocol: parsed.data.protocol,
      endpoint: result.endpoint,
      models: result.models,
    })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : '模型列表获取失败，请稍后重试'
    return jsonError(message, 500)
  }
}
