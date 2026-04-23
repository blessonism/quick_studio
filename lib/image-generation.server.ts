import {
  clampImageCount,
  type EditFileFieldStrategy,
  type GeneratedImageAsset,
  type GeneratedImageResult,
  type ImageRequestAttempt,
  type ImageTaskDiagnostics,
  type ImageTaskForm,
  joinApiUrl,
  resolveOpenAiSize,
} from '@/lib/image-generation'

const REQUEST_TIMEOUT_MS = 300_000

interface ParsedResponse {
  payload: unknown
  preview: string
}

interface OpenAiImagePayload {
  output_format?: string
  b64_json?: string
  url?: string
  revised_prompt?: string
}

interface OpenAiImageResponse {
  data?: OpenAiImagePayload[]
}

interface GeminiInlineData {
  data?: string
  mimeType?: string
  mime_type?: string
}

interface GeminiPart {
  text?: string
  inlineData?: GeminiInlineData
  inline_data?: GeminiInlineData
}

interface GeminiCandidate {
  content?: {
    parts?: GeminiPart[]
  }
}

interface GeminiResponsePayload {
  candidates?: GeminiCandidate[]
}

export interface ImageTaskReferenceImage {
  name: string
  mimeType: string
  buffer: Buffer
  sizeBytes: number
}

export interface ImageTaskExecutionInput extends ImageTaskForm {
  referenceImages: ImageTaskReferenceImage[]
}

export class ImageTaskExecutionError extends Error {
  readonly status: number
  readonly diagnostics: ImageTaskDiagnostics | null

  constructor(message: string, options?: { status?: number; diagnostics?: ImageTaskDiagnostics | null }) {
    super(message)
    this.name = 'ImageTaskExecutionError'
    this.status = options?.status ?? 500
    this.diagnostics = options?.diagnostics ?? null
  }
}

function getTimeoutSignal(timeoutMs: number) {
  if (typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal) {
    return AbortSignal.timeout(timeoutMs)
  }

  return undefined
}

async function fetchWithTimeout(input: string, init: RequestInit) {
  try {
    return await fetch(input, {
      ...init,
      signal: getTimeoutSignal(REQUEST_TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === 'AbortError' || error.name === 'TimeoutError')
    ) {
      throw new ImageTaskExecutionError('请求超时，请稍后重试', { status: 504 })
    }

    throw error
  }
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

function buildResponsePreview(raw: string, payload: unknown) {
  if (typeof payload === 'object' && payload !== null) {
    try {
      return JSON.stringify(payload, null, 2).slice(0, 1500)
    } catch {
      return raw.slice(0, 1500)
    }
  }

  return raw.slice(0, 1500)
}

async function parseResponse(response: Response): Promise<ParsedResponse> {
  const raw = await response.text()
  let payload: unknown = null

  try {
    payload = raw ? JSON.parse(raw) : null
  } catch {
    payload = null
  }

  return {
    payload,
    preview: buildResponsePreview(raw, payload),
  }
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
  const response = await fetchWithTimeout(imageUrl, {
    method: 'GET',
  })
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

function getOpenAiImageList(payload: unknown) {
  const openAiPayload =
    payload && typeof payload === 'object'
      ? (payload as OpenAiImageResponse)
      : null

  return Array.isArray(openAiPayload?.data) ? openAiPayload.data : []
}

function getGeminiParts(payload: unknown) {
  const geminiPayload =
    payload && typeof payload === 'object'
      ? (payload as GeminiResponsePayload)
      : null
  const parts = geminiPayload?.candidates?.[0]?.content?.parts

  return Array.isArray(parts) ? parts : null
}

async function mapOpenAiImageAsset(
  image: OpenAiImagePayload,
): Promise<GeneratedImageAsset> {
  let imageDataUrl = ''
  let mimeType = inferMimeTypeFromFormat(image?.output_format)
  let sourceType: GeneratedImageAsset['sourceType'] = 'b64_json'

  if (typeof image?.b64_json === 'string' && image.b64_json.length > 0) {
    imageDataUrl = `data:${mimeType};base64,${image.b64_json}`
  } else if (typeof image?.url === 'string' && image.url.length > 0) {
    const fetched = await fetchImageAsDataUrl(image.url)
    imageDataUrl = fetched.imageDataUrl
    mimeType = fetched.mimeType
    sourceType = 'url'
  } else {
    throw new Error('中转接口响应中既没有 b64_json，也没有图片 URL')
  }

  return {
    imageDataUrl,
    mimeType,
    sourceType,
    revisedPrompt:
      typeof image?.revised_prompt === 'string' ? image.revised_prompt : null,
  }
}

function pickGeminiImagePart(payload: unknown) {
  const parts = getGeminiParts(payload)
  if (!parts) return null

  return (
    parts.find((part) => part?.inlineData?.data) ??
    parts.find((part) => part?.inline_data?.data) ??
    null
  )
}

function pickGeminiText(payload: unknown) {
  const parts = getGeminiParts(payload)
  if (!parts) return null

  const text = parts
    .map((part) => (typeof part?.text === 'string' ? part.text.trim() : ''))
    .filter(Boolean)
    .join('\n\n')

  return text || null
}

function shouldSendGeminiImageSize(model: string) {
  return !model.includes('gemini-2.5-flash-image')
}

function createAttempt(
  fileFieldName: string | null,
  response: Response,
  preview: string,
): ImageRequestAttempt {
  return {
    fileFieldName,
    httpStatus: response.status,
    ok: response.ok,
    responsePreview: preview,
  }
}

function createDiagnostics(
  input: ImageTaskExecutionInput,
  endpoint: string,
  attempts: ImageRequestAttempt[],
): ImageTaskDiagnostics {
  return {
    requestMode: input.mode,
    endpoint,
    requestSummary: {
      quality: input.quality,
      responseFormat: input.responseFormat,
      imageCount: Number(input.imageCount),
      referenceImageCount: input.referenceImages.length,
    },
    attempts,
  }
}

function buildEditFieldCandidates(strategy: EditFileFieldStrategy) {
  if (strategy === 'auto') {
    return ['image[]', 'image']
  }

  return [strategy]
}

function sanitizeFilename(fileName: string, mimeType: string) {
  const safeName = fileName.replace(/[^\w.-]+/g, '-').replace(/-+/g, '-')
  if (/\.[A-Za-z0-9]+$/.test(safeName)) {
    return safeName
  }

  const extension = mimeType.split('/')[1] || 'png'
  return `${safeName || 'reference'}.${extension}`
}

function createOpenAiEditFormData(
  input: ImageTaskExecutionInput,
  resolvedSize: string,
  fileFieldName: string,
) {
  const formData = new FormData()
  formData.set('model', input.model)
  formData.set('prompt', input.prompt)
  formData.set('n', String(Number(input.imageCount)))
  formData.set('size', resolvedSize)
  formData.set('quality', input.quality)
  formData.set('response_format', input.responseFormat)

  for (const image of input.referenceImages) {
    formData.append(
      fileFieldName,
      new Blob([image.buffer], { type: image.mimeType }),
      sanitizeFilename(image.name, image.mimeType),
    )
  }

  return formData
}

function createResult(
  input: ImageTaskExecutionInput,
  endpoint: string,
  resolvedSize: string,
  images: GeneratedImageAsset[],
  diagnostics: ImageTaskDiagnostics,
  textResponse: string | null,
  successfulFileFieldName: string | null,
): GeneratedImageResult {
  return {
    images,
    warnings: [],
    prompt: input.prompt,
    textResponse,
    generatedAt: new Date().toISOString(),
    diagnostics,
    provider: {
      protocol: input.protocol,
      mode: input.mode,
      endpoint,
      model: input.model,
      aspectRatio: input.aspectRatio,
      resolution: input.resolution,
      resolvedSize,
      quality: input.quality,
      responseFormat: input.responseFormat,
      imageCountRequested: Number(input.imageCount),
      imageCountReturned: images.length,
      referenceImageCount: input.referenceImages.length,
      successfulFileFieldName,
    },
  }
}

async function generateWithOpenAiProtocol(
  input: ImageTaskExecutionInput,
): Promise<GeneratedImageResult> {
  const resolvedSize = resolveOpenAiSize(input.aspectRatio, input.resolution)

  if (input.mode === 'generate') {
    const endpoint = joinApiUrl(input.baseUrl, 'images/generations', 'openai')
    const requestBody = {
      model: input.model,
      prompt: input.prompt,
      n: Number(input.imageCount),
      size: resolvedSize,
      quality: input.quality,
      response_format: input.responseFormat,
    }

    const response = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    })
    const parsed = await parseResponse(response)
    const attempts = [createAttempt(null, response, parsed.preview)]
    const diagnostics = createDiagnostics(input, endpoint, attempts)

    if (!response.ok) {
      throw new ImageTaskExecutionError(
        extractErrorMessage(parsed.payload, `OpenAI 协议请求失败（${response.status}）`),
        {
          status: response.status,
          diagnostics,
        },
      )
    }

    const imageList = getOpenAiImageList(parsed.payload)
    if (imageList.length === 0) {
      throw new ImageTaskExecutionError('中转接口已返回成功，但没有拿到图片数据', {
        diagnostics,
      })
    }

    const images = await Promise.all(imageList.map(mapOpenAiImageAsset))
    return createResult(
      input,
      endpoint,
      resolvedSize,
      images,
      diagnostics,
      null,
      null,
    )
  }

  const endpoint = joinApiUrl(input.baseUrl, 'images/edits', 'openai')
  const attempts: ImageRequestAttempt[] = []
  const candidates = buildEditFieldCandidates(input.editFieldName)

  for (const fileFieldName of candidates) {
    const response = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
      },
      body: createOpenAiEditFormData(input, resolvedSize, fileFieldName),
    })
    const parsed = await parseResponse(response)
    attempts.push(createAttempt(fileFieldName, response, parsed.preview))

    if (!response.ok) {
      continue
    }

    const imageList = getOpenAiImageList(parsed.payload)
    if (imageList.length === 0) {
      continue
    }

    const images = await Promise.all(imageList.map(mapOpenAiImageAsset))
    const diagnostics = createDiagnostics(input, endpoint, attempts)
    return createResult(
      input,
      endpoint,
      resolvedSize,
      images,
      diagnostics,
      null,
      fileFieldName,
    )
  }

  const diagnostics = createDiagnostics(input, endpoint, attempts)
  const lastAttempt = attempts[attempts.length - 1]
  const lastPreviewPayload = lastAttempt?.responsePreview ? lastAttempt.responsePreview : ''
  throw new ImageTaskExecutionError(
    lastPreviewPayload
      ? `图片编辑失败，请检查兼容尝试记录`
      : '图片编辑失败，请稍后重试',
    {
      status: lastAttempt?.httpStatus && lastAttempt.httpStatus >= 400
        ? lastAttempt.httpStatus
        : 500,
      diagnostics,
    },
  )
}

async function generateWithGeminiProtocol(
  input: ImageTaskExecutionInput,
): Promise<GeneratedImageResult> {
  if (input.mode === 'edit') {
    throw new ImageTaskExecutionError('Gemini 协议暂不支持参考图编辑', {
      status: 400,
    })
  }

  const endpoint = joinApiUrl(
    input.baseUrl,
    `models/${encodeURIComponent(input.model)}:generateContent`,
    'gemini',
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

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': input.apiKey,
    },
    body: JSON.stringify(requestBody),
  })
  const parsed = await parseResponse(response)
  const attempts = [createAttempt(null, response, parsed.preview)]
  const diagnostics = createDiagnostics(input, endpoint, attempts)

  if (!response.ok) {
    throw new ImageTaskExecutionError(
      extractErrorMessage(parsed.payload, `Gemini 协议请求失败（${response.status}）`),
      {
        status: response.status,
        diagnostics,
      },
    )
  }

  const imagePart = pickGeminiImagePart(parsed.payload)
  if (!imagePart) {
    throw new ImageTaskExecutionError('Gemini 协议响应里没有找到生成图片', {
      diagnostics,
    })
  }

  const inlineData = imagePart.inlineData ?? imagePart.inline_data
  const mimeType =
    inlineData?.mimeType ?? inlineData?.mime_type ?? 'image/png'
  const data = inlineData?.data
  if (typeof data !== 'string' || data.length === 0) {
    throw new ImageTaskExecutionError('Gemini 协议响应里的图片数据为空', {
      diagnostics,
    })
  }

  return createResult(
    input,
    endpoint,
    shouldSendGeminiImageSize(input.model)
      ? `${input.aspectRatio} / ${input.resolution}`
      : input.aspectRatio,
    [
      {
        imageDataUrl: `data:${mimeType};base64,${data}`,
        mimeType,
        revisedPrompt: null,
        sourceType: 'b64_json',
      },
    ],
    diagnostics,
    pickGeminiText(parsed.payload),
    null,
  )
}

export async function executeImageTask(
  input: ImageTaskExecutionInput,
): Promise<GeneratedImageResult> {
  const normalizedImageCount = clampImageCount(
    input.imageCount,
    input.protocol,
    input.model,
  )
  const normalizedInput =
    normalizedImageCount === input.imageCount
      ? input
      : { ...input, imageCount: normalizedImageCount }

  const warnings: string[] = []
  if (normalizedImageCount !== input.imageCount) {
    warnings.push(
      `当前模型最多支持 ${normalizedImageCount} 张输出，已将请求数量从 ${input.imageCount} 张调整为 ${normalizedImageCount} 张。`,
    )
  }

  const result =
    normalizedInput.protocol === 'openai'
      ? await generateWithOpenAiProtocol(normalizedInput)
      : await generateWithGeminiProtocol(normalizedInput)

  if (
    result.provider.imageCountReturned < result.provider.imageCountRequested
  ) {
    warnings.push(
      `请求 ${result.provider.imageCountRequested} 张，但上游实际只返回了 ${result.provider.imageCountReturned} 张。请检查当前中转接口或模型是否稳定支持多图生成。`,
    )
  }

  return warnings.length > 0 ? { ...result, warnings } : result
}
