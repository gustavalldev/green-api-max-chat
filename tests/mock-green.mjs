// Loaded only by the isolated Playwright server. No fetch falls through to the network.
const queue = []
let attempts = 0
let receipts = 0
let sendCount = 0
const reject = () => Response.json({ message: 'Unexpected request' }, { status: 400 })
function enqueue(body) {
  queue.push({ receiptId: ++receipts, body })
}

globalThis.fetch = async (input, init) => {
  const { host, pathname, search } = new URL(input)
  const [, instance, method, , receipt] = pathname.split('/')
  if (host !== 'api.green-api.com' || instance !== 'waInstance3100000000')
    return Response.json({}, { status: 403 })
  const data = init.body ? JSON.parse(init.body) : {}
  switch (init.method + ' ' + method) {
    case 'GET getStateInstance':
      queue.length = 0
      attempts = receipts = sendCount = 0
      return Response.json({ stateInstance: 'authorized' })
    case 'GET getSettings':
      return Response.json({
        typeInstance: 'v3', webhookUrl: '', incomingWebhook: 'yes',
        outgoingMessageWebhook: 'yes', outgoingAPIMessageWebhook: 'yes', outgoingWebhook: 'yes',
      }, { headers: { Date: new Date().toUTCString() } })
    case 'POST checkAccount':
      if (data.phoneNumber === 70000000466)
        return Response.json({ invokeStatus: { method, status: 'QUOTE_EXCEEDED' } }, { status: 466 })
      return Response.json(data.phoneNumber === 70000000000
        ? { exist: true, chatId: '42017' } : { exist: false, chatId: '' })
    case 'POST sendMessage': {
      if (data.chatId !== '42017' || typeof data.message !== 'string') return reject()
      if (data.message === 'Сбой') return Response.json({}, { status: 503 })
      if (data.message === 'Лимит чатов')
        return Response.json({ quotaData: { method: 'correspondents', status: 'CORRESPONDENTS_QUOTA_EXCEEDED' } }, { status: 466 })
      const idMessage = String(++sendCount)
      if (data.message === 'Потерянный ответ') throw new TypeError('Connection reset after acceptance')
      const reply = {
        typeWebhook: 'incomingMessageReceived',
        idMessage: 'reply-' + idMessage, timestamp: Math.floor(Date.now() / 1000),
        senderData: { chatType: 'user', chatId: data.chatId, senderName: 'Собеседник' },
        messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Ответ на «' + data.message + '»' } },
      }
      if (data.message === 'Вопрос') {
        enqueue(reply)
        enqueue({ ...reply, idMessage: 'late', timestamp: reply.timestamp - 60,
          messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Запоздалое событие' } },
        })
        return Response.json({ idMessage })
      }
      enqueue({ typeWebhook: 'outgoingAPIMessageReceived', idMessage })
      enqueue({ typeWebhook: 'outgoingMessageStatus', chatId: data.chatId, idMessage, status: 'read' })
      enqueue(reply)
      enqueue(reply)
      enqueue({ ...reply, idMessage: 'other', senderData: { chatId: '42018', senderName: 'Второй чат' } })
      return Response.json({ idMessage })
    }
    case 'GET receiveNotification':
      if (search !== '?receiveTimeout=15') return reject()
      await new Promise(resolve => setTimeout(resolve, 80))
      return Response.json(queue[0] ?? null)
    case 'DELETE deleteNotification':
      if (String(queue[0]?.receiptId) !== receipt) return reject()
      // Simulate a lost acknowledgement. The same receipt must be processed safely again.
      if (receipt === '3' && ++attempts === 1) return Response.json({}, { status: 502 })
      queue.shift()
      return Response.json({ result: true })
    default:
      return reject()
  }
}
