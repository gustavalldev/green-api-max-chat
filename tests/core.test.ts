import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { callGreen } from '../server/green.ts'
import { parseNotification, reducer, sendFailure, type State } from '../src/chat.ts'
import { poll } from '../src/poll.ts'
import { ApiError, credentialsError, formatPhone, phoneDigits, type Client } from '../src/protocol.ts'

const credentials = { idInstance: '3100000000', apiTokenInstance: randomUUID(), apiUrl: 'https://3100.api.green-api.com' }
const signal = new AbortController().signal
const incoming = {
  typeWebhook: 'incomingMessageReceived',
  idMessage: '42', timestamp: 1763115112,
  senderData: { chatId: '37', chatType: 'user' },
  messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: 'Привет!' } },
}

test('нормализация номеров РФ и Беларуси', () => {
  assert.equal(phoneDigits('8 (000) 000-00-00'), '70000000000')
  assert.equal(phoneDigits('+7 000 000 00 00'), '70000000000')
  assert.equal(formatPhone(phoneDigits('+375 (00) 000-00-00')), '+375 00 000-00-00')
  for (const raw of ['+7 123', '+1 0000000000', '70000000000!', '+80000000000', '37500000000'])
    assert.equal(phoneDigits(raw), '')
})

test('адрес ограничен HTTPS-хостами GREEN-API, токен не может менять путь', () => {
  assert.equal(credentialsError(credentials), undefined)
  for (const apiUrl of ['http://api.green-api.com', 'https://api.green-api.com.example', 'https://example.com'])
    assert.ok(credentialsError({ ...credentials, apiUrl }))
  assert.ok(credentialsError({ ...credentials, apiTokenInstance: '../abc' }))
})

test('проверка инстанса не меняет настройки и не возвращает их клиенту', async () => {
  for (const [field, value, reason] of [
    ['typeInstance', 'whatsapp', /инстанс MAX/],
    ['incomingWebhook', 'no', /входящих/],
    ['webhookUrl', 'https://example.com', /webhookUrl/],
  ] as const) {
    const methods: string[] = []
    const response = callGreen('connect', credentials, {}, signal, async (url, init) => {
      assert.equal(init?.method, 'GET')
      const method = new URL(String(url)).pathname.split('/')[2]
      methods.push(method)
      return Response.json(method === 'getStateInstance' ? { stateInstance: 'authorized' }
        : { typeInstance: 'v3', incomingWebhook: 'yes', webhookUrl: '', [field]: value })
    })
    await assert.rejects(response, reason)
    assert.deepEqual(methods, ['getStateInstance', 'getSettings'])
  }
})

test('сервер не отправляет пробелы, сообщения длиннее 4000 символов и запросы с неверным chatId', async () => {
  for (const data of [{ chatId: '1', message: ' ' }, { chatId: '1', message: 'п'.repeat(4001) }, { chatId: '-1', message: 'x' }])
    await assert.rejects(callGreen('sendMessage', credentials, data, signal, async () => assert.fail()), ApiError)
})

test('при входе передаётся только время GetSettings, отсутствие Date не мешает входу', async () => {
  const time = Date.UTC(2026, 11, 31, 12)
  for (const date of [new Date(time).toUTCString(), 'invalid', null]) {
    const result = await callGreen('connect', credentials, {}, signal, async url => {
      if (String(url).includes('/getStateInstance/'))
        return Response.json({ stateInstance: 'authorized' }, { headers: { Date: new Date(0).toUTCString() } })
      return Response.json({ typeInstance: 'v3', incomingWebhook: 'yes', webhookUrl: '', webhookUrlToken: 'private' },
        { headers: date ? { Date: date } : {} })
    })
    assert.deepEqual(result, { serverTime: date && date !== 'invalid' ? time : null })
  }
})

test('потерянный ответ отличается от отказа, подробности сетевой ошибки не выводятся', () => {
  for (const issue of [new TypeError('private'), new ApiError('private', true, 408), new ApiError('private', true, 503)]) {
    const failure = sendFailure(issue)
    assert.equal(failure.status, 'unknown')
    assert.match(failure.error!, /Доставка неизвестна.*дубль/)
    assert.doesNotMatch(failure.error!, /private/)
  }
  const limit = sendFailure(new ApiError('Лимит чатов', false, 466))
  assert.deepEqual(limit, { status: 'failed', error: 'Лимит чатов' })
})

test('сервер обрабатывает пустую очередь, неверный ответ, отказ в удалении и лимиты', async () => {
  const receive = (response: Response) => callGreen('receiveNotification', credentials, {}, signal, async () => response)
  assert.equal(await receive(Response.json(null)), null)
  assert.equal(await receive(new Response('')), null)
  assert.equal(await receive(new Response(null, { status: 204 })), null)
  await assert.rejects(receive(new Response('<html>')), { retryable: true })
  await assert.rejects(receive(Response.json({ body: incoming })), { retryable: true })
  await assert.rejects(receive(new Response('html', { status: 429 })), { retryable: true })
  await assert.rejects(receive(Response.json({ message: 'private' }, { status: 403 })), {
    retryable: false, message: /Нет доступа/,
  })
  await assert.rejects(callGreen('deleteNotification', credentials, { receiptId: 7 }, signal,
    async () => Response.json({ result: false })), { retryable: true })
})

test('простой текст, текст с URL и ответ на цитату разбираются без медиа и групп', () => {
  for (const typeMessage of ['quotedMessage', 'extendedTextMessage']) {
    const event = parseNotification({ ...incoming, messageData: { typeMessage, extendedTextMessageData: { text: 'Текст' } } })
    assert.ok(event?.type === 'incoming')
    assert.equal(event.message.text, 'Текст')
  }
  assert.equal(parseNotification({ ...incoming, messageData: { typeMessage: 'imageMessage' } }), null)
  assert.equal(parseNotification({ ...incoming, senderData: { chatType: 'group', chatId: '-37' } }), null)
  assert.equal(parseNotification({ ...incoming, typeWebhook: 'outgoingAPIMessageReceived' }), null)
  assert.equal(parseNotification(null), null)
})

test('входящие до открытия чата, дубли и разные собеседники с одним idMessage', () => {
  const event = parseNotification(incoming)
  assert.ok(event?.type === 'incoming')
  const state = reducer({ chats: [], active: null, early: {} }, event)
  assert.equal(reducer(state, event), state)
  const next = reducer(state, { ...event, chatId: '38' })
  assert.equal(next.chats.length, 2)
  assert.equal(next.chats[1].unread, 1)
  const opened = reducer(next, { type: 'open', chatId: '37', phone: '70000000000' })
  assert.equal(opened.chats[1].messages.length, 1)
  assert.equal(opened.chats[1].unread, 0)
})

test('ранний статус не теряется, прочтение не сбрасывается, ошибки MAX отображаются', () => {
  const chatId = '37'
  const sent = { type: 'sent', chatId, localId: 'local', id: '431' } as const
  const state: State = reducer({ chats: [], active: chatId, early: {} }, {
    type: 'send', chatId, message: { id: 'local', time: 1, text: 'Тест', status: 'pending' },
  })
  const status = (value: string) => parseNotification({
    typeWebhook: 'outgoingMessageStatus', chatId, status: value, idMessage: '431',
  })!
  const read = reducer(reducer(state, status('read')), sent)
  assert.equal(reducer(read, status('delivered')).chats[0].messages[0].status, 'read')
  assert.deepEqual(read.early, {})
  for (const value of ['failed', 'noAccount', 'suspended'])
    assert.equal(reducer(reducer(state, sent), status(value)).chats[0].messages[0].status, 'failed')
})

test('последовательный опрос подтверждает пропущенные события и останавливается по abort', async () => {
  const controller = new AbortController()
  const calls: string[] = []
  let counter = 0
  const client: Client = {
    connect: async () => ({ serverTime: null }),
    checkAccount: async () => assert.fail(),
    sendMessage: async () => assert.fail(),
    async receiveNotification() {
      calls.push('get')
      if (++counter === 3) controller.abort()
      return { receiptId: counter, body: counter === 1 ? {} : incoming }
    },
    async deleteNotification(_, { receiptId }) {
      calls.push('delete ' + receiptId)
      return true
    },
  }
  await poll(client, controller.signal, event => calls.push(event.type), assert.fail)
  assert.deepEqual(calls, ['get', 'delete 1', 'get', 'incoming', 'delete 2', 'get'])
})

test('HTTP 466 различает лимиты и не раскрывает данные из ответа GREEN-API', async () => {
  for (const [payload, reason] of [
    [{ quotaData: { method: 'correspondents', status: 'CORRESPONDENTS_QUOTA_EXCEEDED' } }, /лимит чатов/],
    [{ correspondentsStatus: { status: 'QUOTE_EXCEEDED' } }, /лимит чатов/],
    [{ invokeStatus: { method: 'checkAccount', status: 'QUOTE_EXCEEDED' } }, /лимит проверок номеров/],
    [{ invokeStatus: { method: 'sendMessage', status: 'QUOTE_EXCEEDED' } }, /лимит вызовов метода/],
    [{}, /квота тарифа/],
  ] as const) {
    const response = callGreen('checkAccount', credentials, { phoneNumber: 70000000000 }, signal, async () =>
      Response.json({ ...payload, description: credentials.apiTokenInstance, message: 'private' }, { status: 466 }))
    await assert.rejects(response, (error: unknown) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.httpStatus, 466)
      assert.equal(error.retryable, false)
      assert.match(error.message, /HTTP 466/)
      assert.match(error.message, reason)
      assert.ok(!error.message.includes(credentials.apiTokenInstance) && !error.message.includes('private'))
      return true
    })
  }
  await assert.rejects(callGreen('receiveNotification', credentials, {}, signal, async () =>
    new Response('untrusted', { status: 466 })), { httpStatus: 466, retryable: false, message: /квота тарифа/ })
})

test('позднее событие сохраняет последнее превью, порядок диалогов и счётчик непрочитанных', () => {
  const receive = (state: State, chatId: string, time: number, text: string) => reducer(state, {
    type: 'incoming', chatId, message: { id: text, time, text },
  })
  let state: State = { active: null, early: {}, chats: [] }
  state = receive(state, '10', 1000, 'Первое')
  state = receive(state, '10', 3000, 'Актуальное')
  state = receive(state, '11', 4000, 'Другой диалог')
  state = receive(state, '10', 2000, 'Запоздалое')
  assert.deepEqual(state.chats.map(chat => chat.id), ['11', '10'])
  assert.deepEqual(state.chats[1].messages.map(m => m.text), ['Первое', 'Запоздалое', 'Актуальное'])
  assert.equal(state.chats[1].unread, 3)
  state = receive(state, '12', 500, 'Старый диалог')
  assert.deepEqual(state.chats.map(chat => chat.id), ['11', '10', '12'])
  state = receive(state, '10', 4000, 'Ответ в ту же секунду')
  assert.equal(state.chats[0].messages.at(-1)?.text, 'Ответ в ту же секунду')
  assert.equal(receive(state, '10', 2000, 'Запоздалое'), state)
})
