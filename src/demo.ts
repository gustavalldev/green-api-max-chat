import type { Chat, Message } from './chat.ts'
import type { Client, Receipt } from './protocol.ts'
import { pause } from './poll.ts'

// All demo data lives in this tab. The demo has no credentials or HTTP transport.
export function createDemo() {
  const now = Date.now()
  let sequence = 0
  function line(minutes: number, text: string, mine = false): Message {
    return {
      id: String(++sequence), text, time: now - minutes * 60_000,
      status: mine ? 'read' : undefined,
    }
  }
  const chats: Chat[] = [
    { id: '18', name: 'Лера Соколова', unread: 0, messages: [
      line(21, 'Слышал, сегодня будет звездопад?'),
      line(19, 'Да! Поедем за город?', true),
      line(16, 'Я за! Знаю хорошее место у озера.\nТам совсем нет фонарей.'),
      line(12, 'Захвачу плед и термос с чаем', true),
      line(9, 'А я возьму фотоаппарат и штатив'),
      line(8, 'Во сколько выезжаем?'),
      line(4, 'Заеду за тобой в восемь', true),
      line(1, 'Договорились! Жду у подъезда'),
    ] },
    { id: '37', name: 'Миша Ветров', unread: 2, messages: [
      line(41, 'Ты уже проявил плёнку?', true),
      line(27, 'Только что забрал из лаборатории'),
      line(26, 'Покажу кадры вечером!'),
    ] },
    { id: '29', name: 'Соня Лисина', unread: 0, messages: [
      line(58, 'Забронировала корт на воскресенье'),
      line(52, 'Отлично, до встречи!', true),
    ] },
    { id: '54', name: 'Даня Орлов', unread: 0, messages: [
      line(114, 'Есть идеи на выходные?', true),
      line(93, 'Может, на великах в парк?'),
    ] },
  ]
  const queue: (Receipt & { at: number })[] = []
  function enqueue(delay: number, body: object) {
    queue.push({ receiptId: ++sequence, at: Date.now() + delay, body })
  }
  const client: Client = {
    connect: async () => ({ serverTime: null }),
    checkAccount: async (_, { phoneNumber }) => String(phoneNumber),
    async sendMessage(signal, { chatId, message }) {
      await pause(180, signal)
      signal.throwIfAborted()
      const idMessage = String(++sequence)
      enqueue(350, { typeWebhook: 'outgoingMessageStatus', chatId, idMessage, status: 'read' })
      enqueue(1100, {
        typeWebhook: 'incomingMessageReceived',
        idMessage: String(++sequence), senderData: { chatId, chatType: 'user' },
        messageData: { typeMessage: 'textMessage', textMessageData: {
          textMessage: 'Демоответ на сообщение «' + message.slice(0, 100) + (message.length > 100 ? '…' : '') + '»',
        } },
      })
      return idMessage
    },
    async receiveNotification(signal) {
      while (!signal.aborted) {
        if (queue[0]?.at <= Date.now()) return queue[0]
        await pause(200, signal)
      }
      return null
    },
    async deleteNotification(_, { receiptId }) {
      if (queue[0]?.receiptId === receiptId) queue.shift()
      return true
    },
  }
  return { client, chats, demo: true }
}
