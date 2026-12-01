import { isDeepStrictEqual } from "node:util"
import type { Command, Design } from "./design"
import { StudioError } from "./errors"
import type { Site } from "./sites"

type Publication = { published: Design | null; published_revision: number | null; rollback_revision: number | null }
export type Revision = Publication & { revision: number; draft: Design | null }
export type AdminState = { revision: number; draft: Design | null; published: Design | null; canRollback: boolean }
export interface RevisionRepository {
  latest(site: Site): Promise<Revision | undefined>
  publicationAt(site: Site, revision: number): Promise<Publication | undefined>
  append(site: Site, row: Revision): Promise<boolean>
}

const brandDefault: Publication = { published: null, published_revision: null, rollback_revision: null }
const empty: Revision = { ...brandDefault, revision: 0, draft: null }
const conflict = () => new StudioError(409, "Site revision changed; reload before retrying")

export function toAdminState(row: Revision = empty): AdminState {
  return { revision: row.revision, draft: row.draft, published: row.published, canRollback: row.rollback_revision !== null }
}

export async function applyCommand(repository: RevisionRepository, site: Site, command: Command): Promise<AdminState> {
  const current = (await repository.latest(site)) ?? empty
  if (current.revision !== command.revision) throw conflict()
  const next: Revision = { ...current, revision: current.revision + 1 }

  if (command.action === "save") {
    next.draft = command.design
  } else if (command.action === "publish") {
    if (!current.draft) throw new StudioError(422, "Save a draft before publishing")
    if (isDeepStrictEqual(current.draft, current.published)) throw new StudioError(422, "The saved draft is already published")
    next.published = current.draft
    next.published_revision = next.revision
    next.rollback_revision = current.published_revision ?? 0
  } else {
    if (current.rollback_revision === null) throw new StudioError(422, "No earlier publication is available")
    const previous = current.rollback_revision === 0 ? brandDefault : await repository.publicationAt(site, current.rollback_revision)
    if (!previous) throw new StudioError(503, "Publication history is unavailable")
    next.published = previous.published
    next.published_revision = previous.published_revision
    next.rollback_revision = previous.rollback_revision
  }

  if (!await repository.append(site, next)) throw conflict()
  return toAdminState(next)
}
