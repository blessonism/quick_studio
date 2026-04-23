import {
  type GeneratedImageResult,
  type ImageGenerationRequest,
  joinApiUrl,
  resolveOpenAiSize,
  imageGenerationRequestSchema,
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

function inferMimeTypeFromFormat(format: string | null | undefined) {
  switch (format) {
    case 'jpeg':
    case 'jpg':
      return 'image/jpeg'
    case 'webp':
      return 'image/webp'
    default:
      return 'image/png'
  }
}

async function fetchImageAsDataUrl(imageUrl: string) {
  const response = await fetch(imageUrl, { cache: 'no-store' })
  if (!response.ok) {
    throw new Error(`无法读取中转接口返回的图片 URL：${response.status}`)
  }

  const buffer = Buffer.from(await response.arrayBuffer())
  const mimeType = response.headers.get('content-type') || 'image/png'
  return {
    imageDataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
    mimeType,
  }
}

async function mapOpenAiImageAsset(image: any) {
  let imageDataUrl = ''
  let mimeType = inferMimeTypeFromFormat(image?.output_format)

  if (typeof image?.b64_json === 'string' && image.b64_json.length > 0) {
    imageDataUrl = `data:${mimeType};base64,${image.b64_json}`
  } else if (typeof image?.url === 'string' && image.url.length > 0) {
    const fetched = await fetchImageAsDataUrl(image.url)
    imageDataUrl = fetched.imageDataUrl
    mimeType = fetched.mimeType
  } else {
    throw new Error('中转接口响应中既没有 b64_json，也没有图片 URL')
  }

  return {
    imageDataUrl,
    mimeType,
    revisedPrompt:
      typeof image?.revised_prompt === 'string' ? image.revised_prompt : null,
  }
}

async function generateWithOpenAiProtocol(
  input: ImageGenerationRequest,
): Promise<GeneratedImageResult> {
  const endpoint = joinApiUrl(input.baseUrl, 'images/generations')
  const resolvedSize = resolveOpenAiSize(input.aspectRatio, input.resolution)
  const requestBody = {
    model: input.model,
    prompt: input.prompt,
    n: Number(input.imageCount),
    size: resolvedSize,
    response_format: 'b64_json',
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
    body: JSON.stringify(requestBody),
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(
      extractErrorMessage(payload, `OpenAI 协议请求失败（${response.status}）`),
    )
  }

  const imageList = Array.isArray(payload?.data) ? payload.data : []
  if (imageList.length === 0) {
    throw new Error('中转接口已返回成功，但没有拿到图片数据')
  }

  const images = await Promise.all(imageList.map(mapOpenAiImageAsset))

  return {
    images,
    prompt: input.prompt,
    textResponse: null,
    generatedAt: new Date().toISOString(),
    provider: {
      protocol: 'openai',
      endpoint,
      model: input.model,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
      resolvedSize,
      imageCountRequested: Number(input.imageCount),
      imageCountReturned: images.length,
    },
  }
}

function pickGeminiImagePart(payload: any) {
  const parts = payload?.candidates?.[0]?.content?.parts
  if (!Array.isArray(parts)) return null

  return (
    parts.find((part) => part?.inlineData?.data) ??
    parts.find((part) => part?.inline_data?.data) ??
    null
  )
}

function pickGeminiText(payload: any) {
  const parts = payload?.candidates?.[0]?.content?.parts
  if (!Array.isArray(parts)) return null

  const text = parts
    .map((part) => (typeof part?.text === 'string' ? part.text.trim() : ''))
    .filter(Boolean)
    .join('\n\n')

  return text || null
}

function shouldSendGeminiImageSize(model: string) {
  return !model.includes('gemini-2.5-flash-image')
}

async function generateWithGeminiProtocol(
  input: ImageGenerationRequest,
): Promise<GeneratedImageResult> {
  const endpoint = joinApiUrl(
    input.baseUrl,
    `models/${encodeURIComponent(input.model)}:generateContent`,
  )

  const imageConfig: Record<string, string> = {
    aspectRatio: input.aspectRatio,
  }
  if (shouldSendGeminiImageSize(input.model)) {
    imageConfig.imageSize = input.resolution
  }

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [{ text: input.prompt }],
      },
    ],
    generationConfig: {
      responseModalities: ['TEXT', 'IMAGE'],
      imageConfig,
    },
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': input.apiKey,
    },
    cache: 'no-store',
    body: JSON.stringify(requestBody),
  })

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(
      extractErrorMessage(payload, `Gemini 协议请求失败（${response.status}）`),
    )
  }

  const imagePart = pickGeminiImagePart(payload)
  if (!imagePart) {
    throw new Error('Gemini 协议响应里没有找到生成图片')
  }

  const inlineData = imagePart.inlineData ?? imagePart.inline_data
  const mimeType =
    inlineData?.mimeType ?? inlineData?.mime_type ?? 'image/png'
  const data = inlineData?.data
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('Gemini 协议响应里的图片数据为空')
  }

  return {
    images: [
      {
        imageDataUrl: `data:${mimeType};base64,${data}`,
        mimeType,
        revisedPrompt: null,
      },
    ],
    prompt: input.prompt,
    textResponse: pickGeminiText(payload),
    generatedAt: new Date().toISOString(),
    provider: {
      protocol: 'gemini',
      endpoint,
      model: input.model,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
      resolvedSize: shouldSendGeminiImageSize(input.model)
        ? `${input.aspectRatio} / ${input.resolution}`
        : input.aspectRatio,
      imageCountRequested: 1,
      imageCountReturned: 1,
    },
  }
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  const parsed = imageGenerationRequestSchema.safeParse(body)

  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? '请求参数不合法')
  }

  try {
    const result =
      parsed.data.protocol === 'openai'
        ? await generateWithOpenAiProtocol(parsed.data)
        : await generateWithGeminiProtocol(parsed.data)

    return Response.json(result)
  } catch (error) {
    const message =
      error instanceof Error ? error.message : '图片生成失败，请稍后重试'
    return jsonError(message, 500)
  }
}
