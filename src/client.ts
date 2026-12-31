import { ApiError, type Client, type Credentials, type Methods } from './protocol.ts'

export function createClient(credentials: Credentials): Client {
  async function request<K extends keyof Methods>(method: K, signal: AbortSignal, data?: Methods[K]['input']) {
    const response = await fetch('/api/' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal,
      body: JSON.stringify({ credentials, data }),
    })
    const body = await response.json()
    if (!response.ok) throw new ApiError(body.error, body.retryable, response.status)
    if (method === 'sendMessage' && (typeof body.result !== 'string' || !body.result))
      throw new ApiError('Нет подтверждения отправки.', true)
    return body.result as Methods[K]['result']
  }
  return {
    connect: signal => request('connect', signal),
    checkAccount: (signal, data) => request('checkAccount', signal, data),
    sendMessage: (signal, data) => request('sendMessage', signal, data),
    receiveNotification: signal => request('receiveNotification', signal),
    deleteNotification: (signal, data) => request('deleteNotification', signal, data),
  }
}
