import { Check, Checks, Clock, WarningCircle } from '@phosphor-icons/react'
import type { Chat, Message } from './chat.ts'
import { formatPhone } from './protocol.ts'

const timeFormat = new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' })
export const clock = (time: number) => timeFormat.format(time)

export function chatTitle({ phone, id, name }: Chat) {
  return name || (phone ? formatPhone(phone) : 'MAX · ' + id)
}

const gradients = ['#2286f5, #2cc6d4', '#8560da, #f191b8', '#099e91, #75ce8c', '#ea706e, #f9b250']

export function Avatar({ chat, demo, small }: { chat: Chat; demo: boolean; small?: boolean }) {
  const size = small ? 'size-11' : 'size-[54px]'
  if (demo && !chat.phone) return <img alt="" src={'/scenes.svg#s' + chat.id} className={size + ' rounded-full'} />
  const initials = chat.name?.trim().split(/\s+/).slice(0, 2).map(s => s[0]).join('').toUpperCase()
  const color = gradients[Number(chat.id.slice(-2)) % gradients.length]
  return <span aria-hidden className={size + ' grid shrink-0 place-items-center rounded-full text-lg font-bold text-white'}
    style={{ backgroundImage: 'linear-gradient(145deg,' + color + ')' }}>
    {initials || (chat.phone || chat.id).slice(-2)}
  </span>
}

const labels = {
  pending: 'Отправляется', queued: 'Принято GREEN-API', delivered: 'Доставлено',
  read: 'Прочитано', failed: 'Ошибка отправки', unknown: 'Доставка неизвестна',
}

export function DeliveryMark({ status }: Pick<Message, 'status'>) {
  if (!status) return null
  const Icon = status === 'pending' ? Clock : status === 'failed' || status === 'unknown' ? WarningCircle
    : status === 'queued' ? Check : Checks
  return <span role="img" aria-label={labels[status]} title={labels[status]} className={'mark ' + status}>
    <Icon size={17} weight="bold"/>
  </span>
}
