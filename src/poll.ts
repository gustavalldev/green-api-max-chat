import { ApiError, errorText, type Client } from './protocol.ts'
import { parseNotification, type Notification } from './chat.ts'

export function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    const timer = setTimeout(finish, ms)
    function finish() {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    if (signal.aborted) finish()
    else signal.addEventListener('abort', finish, { once: true })
  })
}

export async function poll(
  client: Client, signal: AbortSignal,
  onEvent: (event: Notification) => void, onError: (message: string) => void,
) {
  let failures = 0
  while (!signal.aborted) {
    try {
      const receipt = await client.receiveNotification(signal, undefined)
      if (signal.aborted) return
      if (receipt) {
        const event = parseNotification(receipt.body)
        if (event) onEvent(event)
        // The queue is FIFO. Even unsupported events must be acknowledged.
        await client.deleteNotification(signal, { receiptId: receipt.receiptId })
      } else {
        await pause(250, signal)
      }
      if (failures && !signal.aborted) onError('')
      failures = 0
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof ApiError && !error.retryable) {
        onError(error.message)
        return
      }
      onError(errorText(error) + ' Переподключаемся…')
      await pause(Math.min(1000 * 2 ** failures++, 30_000), signal)
    }
  }
}
