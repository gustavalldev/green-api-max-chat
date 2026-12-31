import { ApiError, phoneDigits, record } from './protocol.ts'

export type Delivery = 'queued' | 'delivered' | 'read' | 'failed' | 'unknown'
export type Message = {
  id: string
  time: number
  text: string
  status?: Delivery | 'pending'
  error?: string
}
export type Chat = {
  id: string
  name?: string
  phone?: string
  messages: Message[]
  unread: number
}
type Status = { status: Delivery; error?: string }
export function sendFailure(issue: unknown): Status {
  if (issue instanceof ApiError && issue.httpStatus < 500 && issue.httpStatus !== 408)
    return { status: 'failed', error: issue.message }
  return {
    status: 'unknown',
    error: 'Доставка неизвестна. Проверьте чат в MAX перед повторной отправкой, чтобы не создать дубль.',
  }
}
export type Notification =
  | { type: 'incoming'; chatId: string; name?: string; phone?: string; message: Message }
  | { type: 'status'; chatId: string; id: string; update: Status }

function delivery(status: unknown): Status | null {
  switch (status) {
    case 'read': case 'delivered': return { status }
    case 'noAccount': return { status: 'failed', error: 'У получателя нет аккаунта MAX.' }
    case 'suspended': return { status: 'failed', error: 'MAX ограничил отправку в этот чат.' }
    case 'notInGroup': case 'failed': return { status: 'failed', error: 'MAX не доставил сообщение.' }
    default: return null
  }
}

export function parseNotification(raw: unknown): Notification | null {
  const { typeWebhook, idMessage, senderData, messageData, timestamp, chatId, status } = record(raw)
  if (typeof idMessage !== 'string' || !idMessage) return null
  if (typeWebhook === 'outgoingMessageStatus') {
    const update = delivery(status)
    if (!update || typeof chatId !== 'string') return null
    return { type: 'status', chatId, id: idMessage, update }
  }
  if (typeWebhook !== 'incomingMessageReceived') return null
  const sender = record(senderData)
  if (sender.chatType === 'group' || typeof sender.chatId !== 'string' || !/^\d+$/.test(sender.chatId))
    return null
  const data = record(messageData)
  let text: unknown
  if (data.typeMessage === 'textMessage') text = record(data.textMessageData).textMessage
  if (data.typeMessage === 'extendedTextMessage' || data.typeMessage === 'quotedMessage')
    text = record(data.extendedTextMessageData).text
  if (typeof text !== 'string' || !text.trim()) return null
  const name = [sender.senderContactName, sender.senderName, sender.chatName]
    .find((s): s is string => typeof s === 'string' && !!s.trim())
  const time = typeof timestamp === 'number' ? timestamp * 1000 : NaN
  return {
    type: 'incoming', chatId: sender.chatId, name,
    phone: phoneDigits(String(sender.senderPhoneNumber)) || undefined,
    message: { id: idMessage, text, time: Number.isFinite(new Date(time).getTime()) ? time : Date.now() },
  }
}

export type State = {
  chats: Chat[]
  active: string | null
  // A delivery notification can arrive before SendMessage returns its id.
  early: Record<string, Status>
}
type Action = Notification
  | { type: 'open'; chatId: string; phone?: string }
  | { type: 'back' }
  | { type: 'send'; chatId: string; message: Message }
  | { type: 'sent'; chatId: string; localId: string; id: string; failure?: Status }

function promote(previous: Status | undefined, next: Status): Status {
  if (previous?.status === 'read' || (previous?.status === 'delivered' && next.status !== 'read'))
    return previous
  return next
}

export function reducer(state: State, action: Action): State {
  if (action.type === 'back') return { ...state, active: null }
  const { chatId } = action
  const existing = state.chats.find(chat => chat.id === chatId)
  const chat: Chat = existing ? { ...existing } : { id: chatId, messages: [], unread: 0 }
  let { active, early } = state
  switch (action.type) {
    case 'open':
      active = chatId
      chat.unread = 0
      if (action.phone) chat.phone = action.phone
      break
    case 'incoming': {
      if (chat.messages.some(m => m.id === action.message.id)) return state
      const position = chat.messages.findLastIndex(m => m.time <= action.message.time) + 1
      chat.phone ??= action.phone
      if (action.name && (!chat.name || position === chat.messages.length)) chat.name = action.name
      if (active !== chatId) chat.unread += 1
      chat.messages = chat.messages.toSpliced(position, 0, action.message)
      break
    }
    case 'send':
      chat.messages = [...chat.messages, action.message]
      break
    case 'sent': {
      const key = chatId + '/' + action.id
      const update: Status = action.failure ?? early[key] ?? { status: 'queued' }
      chat.messages = chat.messages.map(m => m.id === action.localId ? { ...m, id: action.id, ...update } : m)
      if (!chat.messages.some(m => m.status === 'pending'))
        early = Object.fromEntries(Object.entries(early).filter(([k]) => !k.startsWith(chatId + '/')))
      break
    }
    case 'status': {
      const message = chat.messages.find(m => m.status && m.id === action.id)
      if (!message) {
        if (!chat.messages.some(m => m.status === 'pending')) return state
        const key = chatId + '/' + action.id
        return { ...state, early: { ...early, [key]: promote(early[key], action.update) } }
      }
      const update = promote(message.status === 'read' || message.status === 'delivered'
        ? { status: message.status } : undefined, action.update)
      chat.messages = chat.messages.map(m => m === message ? { ...m, error: undefined, ...update } : m)
    }
  }
  let chats = existing ? state.chats.map(c => c === existing ? chat : c) : [chat, ...state.chats]
  if ((action.type === 'incoming' || action.type === 'send') && chat.messages.at(-1) === action.message) {
    chats = chats.filter(c => c !== chat)
    const position = chats.findLastIndex(c => (c.messages.at(-1)?.time ?? 0) > action.message.time) + 1
    chats.splice(position, 0, chat)
  }
  return { chats, active, early }
}
