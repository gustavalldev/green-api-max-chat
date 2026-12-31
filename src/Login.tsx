import { useEffect, useRef, useState, type SubmitEvent } from 'react'
import { CaretDown, Eye, EyeSlash, Info, LockKey, X } from '@phosphor-icons/react'
import { credentialsError, defaultUrl, errorText } from './protocol.ts'
import { createClient } from './client.ts'
import { createDemo } from './demo.ts'
import type { Session } from './main.tsx'

export function Login({ onConnect }: { onConnect: (session: Session) => void }) {
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  const help = useRef<HTMLDialogElement>(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function connect(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const credentials = {
      idInstance: String(form.get('idInstance')).trim(),
      apiTokenInstance: String(form.get('apiTokenInstance')).trim(),
      apiUrl: String(form.get('apiUrl')).trim().replace(/\/$/, '') || defaultUrl,
    }
    const problem = credentialsError(credentials)
    if (problem) return setError(problem)
    setError('')
    setBusy(true)
    setVisible(false)
    const client = createClient(credentials)
    const controller = new AbortController()
    pending.current = controller
    try {
      const { serverTime } = await client.connect(controller.signal, undefined)
      // Anchor outgoing times to the upstream clock without relying on the device's wall clock.
      const serverEpoch = serverTime == null ? undefined : serverTime - performance.now()
      if (!controller.signal.aborted) onConnect({ client, chats: [], demo: false, serverEpoch })
    } catch (issue) {
      setError(errorText(issue))
      setBusy(false)
    }
  }

  return <main className="space-wall grid min-h-dvh place-items-center px-4 py-6">
    <section className="login-panel relative w-full max-w-[444px] rounded-[30px] px-6 py-7 sm:px-10 sm:py-8">
      <button className="icon absolute top-4 right-4" aria-label="Как подключиться" onClick={() => help.current?.showModal()}>
        <Info size={24} />
      </button>
      <img src="/laika.svg" alt="" className="mascot mx-auto h-29" />
      <h1 className="mt-3 text-center text-[26px] font-extrabold tracking-tight">Войти в MAX</h1>
      <p className="mt-1 text-center text-[15px] text-muted">
        Введите данные тестового инстанса из <a className="link whitespace-nowrap" href="https://console.green-api.com/" target="_blank" rel="noreferrer">кабинета GREEN-API</a>
      </p>
      <form className="mt-6" autoComplete="off" onSubmit={connect} onChange={() => setError('')}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="field">idInstance
            <input name="idInstance" inputMode="numeric" placeholder="Номер инстанса" autoComplete="off" />
          </label>
          <div className="field">
            <label htmlFor="token">apiTokenInstance</label>
            <div className="relative">
              <input id="token" name="apiTokenInstance" type={visible ? 'text' : 'password'}
                className="pr-12!" placeholder="Ключ доступа" spellCheck={false} autoComplete="off" autoCapitalize="none" />
              <button type="button" className="icon absolute top-1 right-1" onClick={() => setVisible(!visible)}
                aria-label={visible ? 'Скрыть ключ' : 'Показать ключ'}>
                {visible ? <EyeSlash size={21} /> : <Eye size={21} />}
              </button>
            </div>
          </div>
          <details className="group">
            <summary className="inline-flex cursor-pointer items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
              Адрес API <CaretDown className="transition-transform group-open:rotate-180" size={15} />
            </summary>
            <label className="field mt-2">apiUrl
              <input name="apiUrl" type="text" inputMode="url" placeholder={defaultUrl} autoCapitalize="none" spellCheck={false} />
            </label>
          </details>
        </fieldset>
        {error && <p className="error mt-2" role="alert">{error}</p>}
        <button className="primary mt-5" disabled={busy}>{busy ? 'Проверяем данные…' : 'Подключиться'}</button>
        <button className="secondary mt-2.5" type="button" disabled={busy} onClick={() => onConnect(createDemo())}>Открыть демочат</button>
      </form>
      <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[13px] text-muted">
        <LockKey size={16} className="shrink-0"/> Токен хранится только до конца сессии
      </p>
    </section>
    <dialog ref={help} className="modal">
      <button className="icon absolute top-3 right-3" aria-label="Закрыть" onClick={() => help.current?.close()}><X size={21}/></button>
      <h2 className="text-xl font-extrabold">Как подключиться</h2>
      <div className="mt-4 space-y-3 text-[15px] leading-relaxed">
        <p>В <a className="link" href="https://console.green-api.com/" target="_blank" rel="noreferrer">GREEN-API</a> выберите авторизованный инстанс MAX. Скопируйте idInstance и apiTokenInstance. При необходимости укажите apiUrl в разделе «Адрес API».</p>
        <p>Для получения ответов включите уведомления о входящих сообщениях и оставьте webhookUrl пустым.</p>
        <p>Для статусов доставки и прочтения включите уведомления о сообщениях с телефона, сообщениях через API и статусах отправленных сообщений.</p>
        <p>Используйте отдельный тестовый инстанс. Чат подтверждает все события в его очереди. При выходе или обновлении страницы переписка и ключ сбросятся.</p>
        <p>В демочате ответы создаются локально. Сообщения в MAX не уходят.</p>
      </div>
    </dialog>
  </main>
}
