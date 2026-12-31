import { useEffect, useReducer, useRef, useState, type SubmitEvent } from 'react'
import { MagnifyingGlass, NotePencil, Plus, SignOut, X } from '@phosphor-icons/react'
import type { Session } from './main.tsx'
import { Conversation } from './Conversation.tsx'
import { reducer, sendFailure, type Chat } from './chat.ts'
import { errorText, phoneDigits, type Client } from './protocol.ts'
import { poll } from './poll.ts'
import { Avatar, chatTitle, clock, DeliveryMark } from './presenters.tsx'

function NewChat({ chats, client, demo, close, open }: {
  chats: Chat[]
  client: Client
  demo: boolean
  close: () => void
  open: (id: string, phone: string) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const pending = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    ref.current?.showModal()
    ref.current?.querySelector('input')?.focus()
    return () => pending.current?.abort()
  }, [])

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const phone = phoneDigits(String(new FormData(event.currentTarget).get('phone')))
    if (!phone) return setError('Введите номер РФ (+7) или Беларуси (+375) с кодом страны.')
    const existing = chats.find(c => c.phone === phone)
    if (existing) return open(existing.id, phone)
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    try {
      const id = await client.checkAccount(controller.signal, { phoneNumber: Number(phone) })
      if (!controller.signal.aborted) open(id, phone)
    } catch (issue) {
      setError(errorText(issue))
      setBusy(false)
    }
  }

  return <dialog className="modal" ref={ref} onCancel={close} aria-labelledby="create-title">
    <button aria-label="Закрыть" className="icon absolute top-3 right-3" onClick={close}><X size={21}/></button>
    <h2 id="create-title" className="text-xl font-extrabold">Новый чат</h2>
    <form className="mt-5" onSubmit={submit} autoComplete="off">
      <label className="field">Номер получателя
        <input type="tel" name="phone" placeholder="+7 000 000-00-00" autoComplete="off"
          autoFocus disabled={busy} onChange={() => setError('')} />
      </label>
      <p className="mt-2 text-sm text-muted">{demo ? 'Демо. Используйте вымышленный номер. Сообщения останутся в браузере.' : 'Номер MAX с кодом +7 или +375.'}</p>
      {error && <p className="error mt-2" role="alert">{error}</p>}
      <button className="primary mt-6" disabled={busy}>{busy ? 'Проверяем номер…' : 'Создать чат'}</button>
    </form>
  </dialog>
}

export function Messenger({ session, logout }: { session: Session; logout: () => void }) {
  const { client, demo } = session
  const [{ chats, active }, dispatch] = useReducer(reducer, {
    active: session.chats[0]?.id ?? null, chats: session.chats, early: {},
  })
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState('')
  const [connectionError, setConnectionError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const sends = useRef(new Set<AbortController>())
  const localSequence = useRef(0)
  const drafts = useRef(new Map<string, string>())

  useEffect(() => {
    const pending = sends.current
    return () => pending.forEach(controller => controller.abort())
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void poll(client, controller.signal, dispatch, setConnectionError)
    return () => controller.abort()
  }, [client, attempt])

  function open(chatId: string, phone?: string) {
    setCreating(false)
    setQuery('')
    dispatch({ type: 'open', chatId, phone })
  }

  function send(text: string): boolean {
    if (!active) return false
    // Local IDs only link a pending bubble to its eventual MAX id in this session.
    const localId = 'local-' + ++localSequence.current
    let controller: AbortController
    try {
      controller = new AbortController()
      // MAX timestamps have second precision. Keep the order of events within a second.
      const now = session.serverEpoch === undefined ? Date.now() : session.serverEpoch + performance.now()
      const time = Math.floor(now / 1000) * 1000
      dispatch({ type: 'send', chatId: active, message: { id: localId, time, text, status: 'pending' } })
    } catch {
      return false
    }
    void deliver(active, localId, text, controller)
    return true
  }

  async function deliver(chatId: string, localId: string, text: string, controller: AbortController) {
    sends.current.add(controller)
    try {
      const id = await client.sendMessage(controller.signal, { chatId, message: text })
      dispatch({ type: 'sent', chatId, localId, id })
    } catch (issue) {
      if (!controller.signal.aborted)
        dispatch({ type: 'sent', chatId, localId, id: localId, failure: sendFailure(issue) })
    } finally {
      sends.current.delete(controller)
    }
  }

  const current = chats.find(chat => chat.id === active)
  const search = query.trim().toLowerCase()
  const filtered = chats.filter(chat => chatTitle(chat).toLowerCase().includes(search)
    || (search.replace(/\D/g, '') && chat.phone?.includes(search.replace(/\D/g, ''))))

  return <main className="flex h-dvh flex-col">
    {connectionError && <div role="alert" className="flex flex-wrap items-center justify-center gap-x-3 bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
      Получение уведомлений приостановлено. {connectionError}
      <button className="font-bold underline" onClick={() => { setConnectionError(''); setAttempt(n => n + 1) }}>Повторить</button>
    </div>}
    <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[clamp(304px,29vw,396px)_minmax(0,1fr)]">
      <aside className={'min-h-0 min-w-0 flex-col border-r border-line bg-white ' + (active ? 'hidden md:flex' : 'flex')}>
        <div className="flex h-19 shrink-0 items-center justify-between pr-4 pl-6">
          <h1 className="text-[26px] font-extrabold tracking-tight">Чаты</h1>
          <button className="icon text-brand!" aria-label="Новый чат" title="Новый чат" onClick={() => setCreating(true)}>
            <NotePencil size={26} weight="bold"/>
          </button>
        </div>
        {chats.length > 0 && <div className="mx-4 mb-3 flex items-center gap-2 rounded-[14px] bg-surface px-3 text-muted focus-within:ring-2 focus-within:ring-brand/50">
          <MagnifyingGlass className="shrink-0" size={20} weight="bold"/>
          <input type="search" className="min-w-0 flex-1 py-2.5 text-[15px] text-ink outline-none!" aria-label="Поиск чатов" placeholder="Поиск" value={query} onChange={event => setQuery(event.target.value)} />
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto px-2">
          {!chats.length ? <div className="mx-auto mt-16 max-w-60 text-center md:mt-8">
            <img className="mx-auto mb-4 h-28 md:hidden" src="/laika.svg" alt="" />
            <p className="mb-1 font-bold">Здесь пока нет чатов</p>
            <p className="mb-5 text-sm text-muted">Создайте чат по номеру телефона или дождитесь сообщения</p>
            <button className="secondary" onClick={() => setCreating(true)}><Plus weight="bold" size={17}/>Новый чат</button>
          </div> : !filtered.length ? <p className="mt-8 text-center text-sm text-muted">Ничего не найдено</p>
            : filtered.map(chat => {
              const last = chat.messages.at(-1)
              const selected = active === chat.id
              return <button key={chat.id} className={'chat-row ' + (selected ? 'selected' : '')}
                onClick={() => open(chat.id)} aria-current={selected}>
                <Avatar chat={chat} demo={demo}/>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="mr-auto truncate font-extrabold">{chatTitle(chat)}</span>
                    {last && <><DeliveryMark status={last.status}/><span className="text-[12px] font-medium text-muted">{clock(last.time)}</span></>}
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <span className="mr-auto truncate text-[14px] text-muted">{last?.text ?? 'Нет сообщений'}</span>
                    {chat.unread > 0 && <span className="rounded-full bg-brand px-1.5 text-xs leading-5 font-bold text-white">{chat.unread}</span>}
                  </div>
                </div>
              </button>
            })}
        </div>
        <div className="flex items-center gap-3 border-t border-line px-5 py-4">
          <img className="size-10" src="/orbit.svg" alt=""/>
          <div className="mr-auto text-sm font-bold">MAX <span className="text-muted">·</span> GREEN-API
            <p className="mt-0.5 flex items-center gap-1.5 text-[13px] font-medium text-muted">
              <span className={'size-2 rounded-full ' + (connectionError ? 'bg-orange-500' : demo ? 'bg-brand' : 'bg-emerald-500')} />
              {demo ? 'Деморежим' : connectionError ? 'Нет связи' : 'Подключено'}
            </p>
          </div>
          <button className="icon" aria-label="Выйти" title="Выйти" onClick={logout}><SignOut size={23}/></button>
        </div>
      </aside>

      {current ? <Conversation key={current.id} chat={current} demo={demo} send={send}
        back={() => dispatch({ type: 'back' })} drafts={drafts.current} />
        : <section className="space-wall hidden place-items-center md:grid">
          <div className="text-center">
            <img src="/laika.svg" alt="" className="mx-auto mb-5 h-32"/>
            <p className="rounded-full bg-white/90 px-5 py-2.5 text-[15px] font-semibold">
              {chats.length ? 'Выберите чат или начните новый' : 'Начните первый диалог в MAX'}
            </p>
          </div>
        </section>}
    </div>
    {creating && <NewChat chats={chats} client={client} demo={demo} open={open} close={() => setCreating(false)} />}
  </main>
}
