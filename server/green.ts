import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  ApiError, credentialsError, maxLength, phoneDigits, record,
  type Credentials, type Methods,
} from '../src/protocol.ts'

const invalidResponse = () => new ApiError('GREEN-API вернул неполный ответ. Попробуйте позже.', true)

function quotaError(payload: unknown) {
  const { quotaData, correspondentsStatus, invokeStatus } = record(payload)
  const exceeded = (value: unknown) => {
    const { status } = record(value)
    return status === 'CORRESPONDENTS_QUOTA_EXCEEDED' || status === 'QUOTE_EXCEEDED' || status === 'QUOTA_EXCEEDED'
  }
  const quota = record([quotaData, invokeStatus].find(exceeded))
  let detail = 'Исчерпана месячная квота тарифа MAX Developer.'
  if (exceeded(correspondentsStatus) || quota.method === 'correspondents' || quota.status === 'CORRESPONDENTS_QUOTA_EXCEEDED') {
    detail = 'Исчерпан месячный лимит чатов MAX Developer. Выберите чат из уже использованных.'
  } else if (quota.status) {
    detail = quota.method === 'checkAccount'
      ? 'Исчерпан месячный лимит проверок номеров MAX Developer.'
      : 'Исчерпан месячный лимит вызовов метода на тарифе MAX Developer.'
  }
  // Upstream descriptions may contain identifiers. Only return our own diagnostic.
  return new ApiError('GREEN-API (HTTP 466). ' + detail + ' Проверьте лимиты в кабинете GREEN-API.', false, 466)
}

function httpError(status: number, payload?: unknown) {
  if (status === 466) return quotaError(payload)
  const { message } = record(payload)
  if (status === 469) return new ApiError('MAX временно ограничил проверки номеров. Попробуйте позже.')
  if (status === 408) return new ApiError('Время ожидания ответа GREEN-API истекло.', true, 408)
  if (status === 429) return new ApiError('Слишком много запросов. Попробуйте позже.', true, 429)
  if (status === 403 && message === 'Your account is suspended')
    return new ApiError('MAX временно ограничил отправку сообщений.')
  if ([401, 403, 404].includes(status))
    return new ApiError('Нет доступа. Проверьте idInstance, токен и адрес API.')
  if (status === 400 && String(message).includes('custom webhook'))
    return new ApiError('Для HTTP API нужен инстанс с пустым webhookUrl.')
  if (status >= 500) return new ApiError('GREEN-API временно недоступен.', true)
  return new ApiError('GREEN-API отклонил запрос. Проверьте введённые данные.')
}

type Method = keyof Methods | 'getStateInstance' | 'getSettings'

// Keep the credential-bearing upstream URL on the local server. Never forward raw errors.
export async function callGreen(
  method: Method, credentials: Credentials, input: unknown, signal: AbortSignal, send = fetch,
) {
  const error = credentialsError(credentials)
  if (error) throw new ApiError(error)
  const { idInstance, apiTokenInstance, apiUrl } = credentials
  const data = record(input)
  let serverTime: number | null = null

  async function request(name: Method, body?: object, suffix = '') {
    const url = apiUrl + '/waInstance' + idInstance + '/' + name + '/' + apiTokenInstance + suffix
    const response = await send(url, {
      method: name === 'deleteNotification' ? 'DELETE' : body ? 'POST' : 'GET',
      redirect: 'error',
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
    })
    const raw = await response.text()
    if (name === 'getSettings') {
      const time = Date.parse(response.headers.get('date') ?? '')
      if (Number.isFinite(time)) serverTime = time
    }
    if (response.ok && name === 'receiveNotification' && !raw.trim()) return null
    let payload: unknown
    try {
      payload = JSON.parse(raw)
    } catch {
      if (!response.ok) throw httpError(response.status)
      throw invalidResponse()
    }
    if (!response.ok) throw httpError(response.status, payload)
    return payload
  }

  switch (method) {
    case 'connect': {
      const { stateInstance } = record(await request('getStateInstance'))
      if (stateInstance === 'starting') throw new ApiError('Инстанс запускается. Повторите вход через пару минут.')
      if (stateInstance === 'blocked') throw new ApiError('Аккаунт MAX заблокирован.')
      if (stateInstance !== 'authorized' && stateInstance !== 'suspended')
        throw new ApiError('Завершите авторизацию MAX в кабинете GREEN-API.')
      const settings = record(await request('getSettings'))
      if (settings.typeInstance !== 'v3') throw new ApiError('Нужен инстанс MAX (v3).')
      if (settings.webhookUrl) throw new ApiError('Для HTTP API нужен инстанс с пустым webhookUrl.')
      if (settings.incomingWebhook !== 'yes')
        throw new ApiError('Включите уведомления о входящих сообщениях в кабинете GREEN-API.')
      return { serverTime }
    }
    case 'checkAccount': {
      const { phoneNumber } = data
      if (typeof phoneNumber !== 'number' || phoneDigits(String(phoneNumber)) !== String(phoneNumber))
        throw new ApiError('Проверьте номер телефона.')
      const account = record(await request(method, { phoneNumber }))
      if (account.exist === false)
        throw new ApiError('Аккаунт не найден. Проверьте номер и доступность поиска в MAX.')
      if (account.reason === 'User get contact info limit reached') throw httpError(469)
      if (account.status === false) throw new ApiError('Проверьте авторизацию инстанса в GREEN-API.')
      if (account.exist !== true || typeof account.chatId !== 'string' || !/^\d+$/.test(account.chatId))
        throw invalidResponse()
      return account.chatId
    }
    case 'sendMessage': {
      const { chatId, message } = data
      if (typeof chatId !== 'string' || !/^\d+$/.test(chatId) ||
          typeof message !== 'string' || !message.trim() || message.length > maxLength)
        throw new ApiError('Проверьте получателя и длину сообщения.')
      const { idMessage } = record(await request(method, { chatId, message }))
      if (typeof idMessage !== 'string' || !idMessage) throw invalidResponse()
      return idMessage
    }
    case 'receiveNotification': {
      const receipt = await request(method, undefined, '?receiveTimeout=15')
      if (receipt === null) return null
      const { receiptId, body } = record(receipt)
      if (typeof receiptId !== 'number' || !Number.isSafeInteger(receiptId) || receiptId < 1 || !body)
        throw invalidResponse()
      return { receiptId, body }
    }
    case 'deleteNotification': {
      const { receiptId } = data
      if (typeof receiptId !== 'number' || !Number.isSafeInteger(receiptId) || receiptId < 1)
        throw new ApiError('Неверный номер уведомления.')
      const result = record(await request(method, undefined, '/' + receiptId))
      if (result.result !== true) throw new ApiError('Не удалось подтвердить уведомление.', true)
      return true
    }
    default:
      throw new ApiError('Неизвестный метод.')
  }
}

export async function greenApi(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  const controller = new AbortController()
  res.on('close', () => controller.abort())
  try {
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json' ||
        (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host))
      throw new ApiError('Недопустимый запрос.')
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) {
      raw += chunk
      if (raw.length > 32_768) throw new ApiError('Слишком большой запрос.')
    }
    const { credentials, data } = JSON.parse(raw)
    const result = await callGreen(req.url?.slice(1) as Method, credentials, data, controller.signal)
    res.end(JSON.stringify({ result }))
  } catch (error) {
    if (res.destroyed) return
    const failure = error instanceof ApiError ? error : new ApiError('Нет связи с GREEN-API.', true)
    res.statusCode = failure.httpStatus
    res.end(JSON.stringify({ error: failure.message, retryable: failure.retryable }))
  }
}
