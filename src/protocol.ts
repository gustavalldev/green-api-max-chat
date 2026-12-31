export type Credentials = { idInstance: string; apiTokenInstance: string; apiUrl: string }
export const defaultUrl = 'https://api.green-api.com'
export const maxLength = 4000

export function credentialsError({ idInstance, apiTokenInstance, apiUrl }: Credentials) {
  if (typeof idInstance !== 'string' || !/^\d{10}$/.test(idInstance))
    return 'Введите 10 цифр idInstance из личного кабинета.'
  if (typeof apiTokenInstance !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/.test(apiTokenInstance))
    return 'Проверьте apiTokenInstance. Скопируйте ключ целиком, без пробелов.'
  if (typeof apiUrl !== 'string' || !/^https:\/\/(?:\d+\.)?api\.green-api\.com$/.test(apiUrl))
    return 'Укажите адрес API из кабинета, например https://3100.api.green-api.com.'
}

export function phoneDigits(raw: string) {
  const value = raw.replace(/[\s()-]/g, '')
  if (/^8\d{10}$/.test(value)) return '7' + value.slice(1)
  return /^\+?(7\d{10}|375\d{9})$/.test(value) ? value.replace(/^\+/, '') : ''
}

export function formatPhone(phone: string) {
  return phone.startsWith('375')
    ? phone.replace(/^(375)(\d{2})(\d{3})(\d{2})(\d{2})$/, '+$1 $2 $3-$4-$5')
    : phone.replace(/^(7)(\d{3})(\d{3})(\d{2})(\d{2})$/, '+$1 $2 $3-$4-$5')
}

export function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
}

export type Receipt = { receiptId: number; body: unknown }
export type Methods = {
  connect: { input: undefined; result: { serverTime: number | null } }
  checkAccount: { input: { phoneNumber: number }; result: string }
  sendMessage: { input: { chatId: string; message: string }; result: string }
  receiveNotification: { input: undefined; result: Receipt | null }
  deleteNotification: { input: { receiptId: number }; result: true }
}

export type Client = {
  [K in keyof Methods]: (signal: AbortSignal, data: Methods[K]['input']) => Promise<Methods[K]['result']>
}

export class ApiError extends Error {
  retryable: boolean
  httpStatus: number
  constructor(message: string, retryable = false, httpStatus = retryable ? 503 : 400) {
    super(message)
    this.retryable = retryable
    this.httpStatus = httpStatus
  }
}

export function errorText(error: unknown) {
  return error instanceof ApiError ? error.message : 'Нет связи с сервером. Проверьте подключение.'
}
