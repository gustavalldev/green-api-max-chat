import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowLeft, PaperPlaneRight } from '@phosphor-icons/react'
import type { Chat } from './chat.ts'
import { formatPhone, maxLength } from './protocol.ts'
import { Avatar, chatTitle, clock, DeliveryMark } from './presenters.tsx'

const day = (time: number) => new Date(time).toDateString()
function dateLabel(time: number) {
  if (day(time) === day(Date.now())) return 'Сегодня'
  return new Date(time).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' })
}

type Props = {
  chat: Chat
  demo: boolean
  back: () => void
  send: (text: string) => boolean
  drafts: Map<string, string>
}

export function Conversation({ chat, demo, back, send, drafts }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState(drafts.get(chat.id) ?? '')
  const [queueError, setQueueError] = useState(false)
  const [away, setAway] = useState(false)
  const last = chat.messages.at(-1)
  const over = draft.length > maxLength

  function scrollDown() {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }
  useLayoutEffect(() => {
    const field = input.current!
    field.style.height = 'auto'
    field.style.height = field.scrollHeight + 'px'
    if (!away || last?.status === 'pending') scrollDown()
  }, [draft, last, away])

  // Only restore the caret on mount. New notifications must not interrupt edits.
  useLayoutEffect(() => {
    const field = input.current!
    if (matchMedia('(pointer: fine) and (hover: hover)').matches) field.focus({ preventScroll: true })
    field.setSelectionRange(field.value.length, field.value.length)
    field.scrollTop = field.scrollHeight
  }, [])

  function update(text: string) {
    setQueueError(false)
    drafts.set(chat.id, text)
    setDraft(text)
  }
  function submit() {
    if (!draft.trim() || over) return
    if (!send(draft)) {
      setQueueError(true)
      input.current?.focus()
      return
    }
    update('')
    setAway(false)
    input.current?.focus()
  }

  return <section className="space-wall relative flex min-h-0 min-w-0 flex-col">
    <header className="flex h-[68px] shrink-0 items-center gap-3 border-b border-line bg-white px-3 md:h-19 md:px-6">
      <button className="icon -mx-1 md:hidden!" aria-label="Назад к чатам" onClick={back}><ArrowLeft size={24}/></button>
      <Avatar chat={chat} demo={demo} small />
      <div className="min-w-0">
        <h2 className="truncate text-[17px] font-extrabold">{chatTitle(chat)}</h2>
        <p className="truncate text-[13px] text-muted">
          {demo ? 'Демочат · автоответы' : chat.name && chat.phone ? formatPhone(chat.phone) : 'Личный чат MAX'}
        </p>
      </div>
    </header>
    <div className="relative min-h-0 flex-1">
      <div ref={box} role="log" aria-label="Переписка" className="h-full overflow-y-auto overscroll-contain px-3 md:px-8"
        onScroll={event => {
          const el = event.currentTarget
          setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 90)
        }}>
        <div className="mx-auto flex min-h-full max-w-[760px] flex-col justify-end pt-5 pb-3">
          {!last && <p className="mx-auto my-auto rounded-full bg-white/90 px-5 py-2 text-sm font-semibold">Отправьте первое сообщение</p>}
          {chat.messages.map((message, index) => {
            const previous = chat.messages[index - 1]
            const next = chat.messages[index + 1]
            const newDay = !previous || day(message.time) !== day(previous.time)
            const sameSender = !newDay && !!message.status === !!previous.status
            const end = !next || !!message.status !== !!next.status || day(message.time) !== day(next.time)
            return <Fragment key={message.id}>
              {newDay && <p className="mx-auto my-3 rounded-full bg-[#365d81]/75 px-3.5 py-1 text-[13px] font-semibold text-white">{dateLabel(message.time)}</p>}
              <div className={'bubble ' + (message.status ? 'mine ' : '') + (end ? 'end ' : '') + (sameSender ? 'mt-1' : 'mt-3')}>
                <span className="message-text" dir="auto">{message.text}</span>
                <span className="meta"><time dateTime={new Date(message.time).toISOString()}>{clock(message.time)}</time>
                  <DeliveryMark status={message.status}/>
                </span>
              </div>
              {message.error && <div role="alert" className="mt-1 max-w-[90%] self-end rounded-xl bg-white px-3 py-2 text-[13px] text-red-700">
                {message.error}{' '}
                <button className="font-bold underline" onClick={() => {
                  update(draft ? draft + '\n' + message.text : message.text)
                  input.current?.focus()
                }}>Вернуть в поле ввода</button>
              </div>}
            </Fragment>
          })}
        </div>
      </div>
      {away && <button className="icon absolute right-4 bottom-4 bg-white! shadow-md" aria-label="К последнему сообщению" onClick={scrollDown}>
        <ArrowDown size={20}/>
      </button>}
    </div>
    <div className="composer px-3 pt-1 md:px-8">
      {queueError && <p role="alert" className="error mx-auto mb-2 max-w-[760px] rounded-xl bg-white px-4 py-2">
        Не удалось добавить сообщение в чат. Текст сохранён. Попробуйте ещё раз.
      </p>}
      <form className="mx-auto flex max-w-[760px] items-end gap-2.5" onSubmit={event => { event.preventDefault(); submit() }}>
        <div className="flex min-w-0 flex-1 items-end gap-2 rounded-[24px] bg-white px-5 py-3.5 shadow-sm focus-within:ring-2 focus-within:ring-brand/25">
          <textarea aria-label="Сообщение" ref={input} value={draft} placeholder="Сообщение" rows={1}
            className="max-h-36 min-w-0 flex-1 resize-none text-base leading-6 outline-none!"
            onChange={event => update(event.target.value)} onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                submit()
              }
            }}/>
          {draft.length >= maxLength - 100 && <span className={'mb-1 text-xs ' + (over ? 'text-red-700' : 'text-muted')}>
            {draft.length}/{maxLength}
          </span>}
        </div>
        <button className="grid size-[52px] shrink-0 place-items-center rounded-full bg-brand text-white shadow-sm hover:bg-deep disabled:bg-[#78b8fa]"
          aria-label="Отправить" disabled={!draft.trim() || over}>
          <PaperPlaneRight className="ml-1" size={26} weight="fill" />
        </button>
      </form>
    </div>
  </section>
}
