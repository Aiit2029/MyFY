import { languageNames, limits, locales, sections } from "./model"
import type { Design, Issue, Locale, Site } from "./model"
import type { Translate } from "./strings"

type Props = { design: Design; update: (design: Design) => void; site: Site; locale: Locale; say: Translate; disabled: boolean; issue: Issue | null }

export function DesignFields({ design, update, site, locale, say, disabled, issue }: Props) {
  const copy = design.copy[locale]
  const patch = (fields: Partial<Design>) => update({ ...design, ...fields })
  const setCopy = (key: keyof typeof limits, value: string) => patch({ copy: { ...design.copy, [locale]: { ...copy, [key]: value } } })
  const move = (index: number, direction: number) => {
    const order = [...design.sections]
    ;[order[index], order[index + direction]] = [order[index + direction], order[index]]
    patch({ sections: order })
  }
  const setLink = (index: number, fields: Partial<Design["navigation"][number]>) => patch({ navigation: design.navigation.map((item, position) => position === index ? { ...item, ...fields } : item) })
  return <fieldset className="studio-fields" disabled={disabled} aria-label={say("editor")}>
    <div className="studio-field-group"><h3>{say("copy")}</h3>
      {(Object.keys(limits) as (keyof typeof limits)[]).map(key => {
        const props = { value: copy[key], lang: locale, maxLength: limits[key], required: true, "aria-invalid": issue?.field === key && issue.locale === locale }
        return <label key={key} className="studio-field"><span>{say(key)}</span>{key === "description"
          ? <textarea {...props} rows={3} onChange={event => setCopy(key, event.target.value)} />
          : <input {...props} onChange={event => setCopy(key, event.target.value)} />}</label>
      })}
    </div>
    <details className="studio-field-group"><summary>{say("appearance")}</summary>
      <label className="studio-field"><span>{say("heroImage")}</span><input value={design.heroImage} maxLength={2048} dir="ltr" aria-invalid={issue?.field === "heroImage"} onChange={event => patch({ heroImage: event.target.value })} /></label>
      <small>{say("imageHelp", { id: site })}</small>
      <label className="studio-field"><span>{say("heroHref")}</span><input value={design.heroHref} maxLength={512} required dir="ltr" aria-invalid={issue?.field === "heroHref"} onChange={event => patch({ heroHref: event.target.value })} /></label><small>{say("linkHint")}</small>
      <div className="studio-colour"><label className="studio-field"><span>{say("accent")}</span><input value={design.accent} maxLength={7} required dir="ltr" aria-invalid={issue?.field === "accent"} onChange={event => patch({ accent: event.target.value })} /></label>
        <input type="color" aria-label={`${say("accent")} · ${design.accent}`} value={/^#[a-f\d]{6}$/i.test(design.accent) ? design.accent : "#000000"} onChange={event => patch({ accent: event.target.value })} /></div>
    </details>
    <details className="studio-field-group"><summary>{say("sections")}</summary><small>{say("sectionHelp")}</small>
      <ul className="studio-section-list">{[...design.sections, ...sections.filter(section => !design.sections.includes(section))].map((section, index) => {
        const checked = design.sections.includes(section)
        return <li key={section}><label><input type="checkbox" checked={checked} disabled={checked && design.sections.length === 1} onChange={() => patch({ sections: checked ? design.sections.filter(value => value !== section) : [...design.sections, section] })} />{say(section)}</label>
          {checked && <div className="studio-actions">{([-1, 1] as const).map(direction => <button key={direction} type="button" className="studio-button studio-step" disabled={index + direction < 0 || index + direction >= design.sections.length}
            aria-label={`${say(direction < 0 ? "up" : "down")} · ${say(section)}`} onClick={() => move(index, direction)}>{direction < 0 ? "↑" : "↓"}</button>)}</div>}</li>
      })}</ul>
    </details>
    <details className="studio-field-group"><summary>{say("navigation")} <small>{design.navigation.length}/8</small></summary><small>{say("navHint")}</small>
      {!design.navigation.length && <p>{say("emptyNav")}</p>}
      {design.navigation.map((item, index) => <fieldset className="studio-nav-item" key={index}><legend>{say("navigation")} {index + 1}</legend>
        <label className="studio-field"><span>{say("destination")}</span><input value={item.href} required maxLength={512} dir="ltr" onChange={event => setLink(index, { href: event.target.value })} /></label>
        {locales.map(language => <label className="studio-field" key={language}><span>{say("label")} · {languageNames[language]}</span><input lang={language} value={item.labels[language]} required maxLength={64} aria-invalid={issue?.field === "navigation" && issue.index === index && issue.locale === language} onChange={event => setLink(index, { labels: { ...item.labels, [language]: event.target.value } })} /></label>)}
        <button className="studio-button" type="button" onClick={() => patch({ navigation: design.navigation.filter((_, position) => index !== position) })}>{say("remove")}</button>
      </fieldset>)}
      <button type="button" className="studio-button" disabled={design.navigation.length >= 8} onClick={() => patch({ navigation: [...design.navigation, { href: "/store", labels: { en: "", zh: "", de: "" } }] })}>{say("add")}</button>
    </details>
  </fieldset>
}
