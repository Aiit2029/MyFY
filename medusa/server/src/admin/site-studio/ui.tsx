import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { adminRequest, ResponseError } from "./api"
import { languageNames, locales } from "./model"
import type { Locale } from "./model"
import type { TextKey, Translate } from "./strings"

export function LanguageField({ value, onChange, label }: { value: Locale; onChange: (value: Locale) => void; label: string }) {
  return <label className="studio-field studio-select-field"><span>{label}</span><select value={value} onChange={event => onChange(event.target.value as Locale)}>
    {locales.map(locale => <option key={locale} value={locale} lang={locale}>{languageNames[locale]}</option>)}
  </select></label>
}

export function Notice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div role={error ? "alert" : "status"} className={`studio-notice${error ? " studio-notice-error" : ""}`}>{children}</div>
}

export function errorText(error: unknown, say: Translate, fallback: TextKey = "unavailable"): string {
  if (error instanceof ResponseError && [401, 403].includes(error.status)) return say("auth")
  return say(fallback)
}

export function ReadFailure({ error, say, retry, fallback }: { error: unknown; say: Translate; retry: () => void; fallback?: TextKey }) {
  return <Notice error><span>{errorText(error, say, fallback)}</span><button type="button" className="studio-button" onClick={retry}>{say("retry")}</button></Notice>
}

export function useRead<Value>(path: string, decode: (raw: unknown) => Value) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ key: string; value?: Value; error?: Error } | null>(null)
  const key = `${path}:${attempt}`
  useEffect(() => {
    const request = new AbortController()
    void adminRequest(path, request.signal).then(decode).then(value => {
      if (!request.signal.aborted) setResult({ key, value })
    }).catch(error => {
      if (!request.signal.aborted) setResult({ key, error: error instanceof Error ? error : new ResponseError(0) })
    })
    return () => request.abort()
  }, [path, key, decode])
  return { value: result?.key === key ? result.value : undefined, error: result?.key === key ? result.error : undefined, retry: () => setAttempt(number => number + 1) }
}

export function Dialog({ title, cancel, children, wide = false }: { title: string; cancel: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog className={`studio-dialog${wide ? " studio-dialog-wide" : ""}`} ref={ref} aria-labelledby={id} onCancel={event => { event.preventDefault(); cancel() }}>
    <h2 id={id}>{title}</h2>{children}
  </dialog>
}

export function Confirm({ title, message, action, cancel, confirm, say }: { title: string; message: string; action: string; cancel: () => void; confirm: () => void; say: Translate }) {
  return <Dialog title={title} cancel={cancel}><p>{message}</p><div className="studio-actions">
    <button type="button" className="studio-button" autoFocus onClick={cancel}>{say("cancel")}</button>
    <button type="button" className="studio-button studio-primary" onClick={confirm}>{action}</button>
  </div></Dialog>
}
