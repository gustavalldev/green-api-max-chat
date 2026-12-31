import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Login } from './Login.tsx'
import { Messenger } from './Messenger.tsx'
import { createDemo } from './demo.ts'
import type { Chat } from './chat.ts'
import type { Client } from './protocol.ts'
import '@fontsource-variable/manrope'
import './styles.css'

export type Session = { client: Client; chats: Chat[]; demo: boolean; serverEpoch?: number }

function App() {
  const [session, setSession] = useState<Session | null>(() =>
    new URLSearchParams(location.search).has('demo') ? createDemo() : null)

  function logout() {
    history.replaceState(null, '', location.pathname)
    setSession(null)
  }

  return session
    ? <Messenger session={session} logout={logout} />
    : <Login onConnect={setSession} />
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
