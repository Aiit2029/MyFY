import { useId } from "react"
import type { FormEvent } from "react"
import { Dialog, Notice } from "../site-studio/ui"
import type { NewEmployee } from "./api"
import type { Say, TeamKey } from "./strings"

export function DiscardDialog({ name, say, cancel, discard }: { name: string; say: Say; cancel: () => void; discard: () => void }) {
  return <Dialog title={say("discardTitle")} cancel={cancel}><p>{say("discardText", { name })}</p>
    <div className="studio-actions"><button type="button" className="studio-button" autoFocus onClick={cancel}>{say("keep")}</button>
      <button type="button" className="studio-button studio-primary" onClick={discard}>{say("discard")}</button></div>
  </Dialog>
}

type CreateProps = { say: Say; busy: boolean; issue: TeamKey | null; invalid: () => void; close: () => void; submit: (data: NewEmployee) => void }

export function CreateDialog({ say, busy, issue, invalid, close, submit }: CreateProps) {
  const hintId = useId()
  const uncertain = issue === "createUnknown"
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || uncertain) return
    const fields = event.currentTarget.elements
    const field = (key: string) => fields.namedItem(key) as HTMLInputElement
    const name = field("name").value.trim(), email = field("email").value.trim().toLowerCase()
    const passwordField = field("password"), password = passwordField.value
    passwordField.value = ""
    if (!name || /[\x00-\x1f\x7f-\x9f]/.test(name) || !email || !password.trim() || password.length < 12 || password.length > 128) { invalid(); return }
    submit({ name, email, password })
  }
  return <Dialog title={say("add")} cancel={close}><p>{say("accountNote")}</p>
    <form method="post" autoComplete="off" onSubmit={create}>
      <fieldset className="studio-fields team-create-fields" disabled={busy || uncertain}>
        <label className="studio-field"><span>{say("name")}</span><input name="name" type="text" autoComplete="off" maxLength={80} autoFocus required /></label>
        <label className="studio-field"><span>{say("email")}</span><input name="email" type="email" autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={254} required /></label>
        <label className="studio-field"><span>{say("password")}</span><input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} aria-describedby={hintId} required /></label>
        <small id={hintId}>{say("passwordHint")}</small>
      </fieldset>
      {issue && <Notice error><span>{say(issue)}</span></Notice>}
      <div className="studio-actions"><button type="button" className="studio-button" disabled={busy} onClick={close}>{say(uncertain ? "reloadEmployees" : "cancel")}</button>
        {!uncertain && <button type="submit" className="studio-button studio-primary" disabled={busy} data-testid="team-create">{say(busy ? "creating" : "create")}</button>}</div>
    </form>
  </Dialog>
}
