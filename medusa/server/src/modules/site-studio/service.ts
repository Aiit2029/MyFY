import type { EntityManager, Knex } from "@medusajs/framework/mikro-orm/knex"
import { defineJoinerConfig } from "@medusajs/framework/utils"
import type { Command, Design } from "../../site-studio/design"
import { applyCommand, toAdminState, type Revision, type RevisionRepository } from "../../site-studio/revisions"
import type { Site } from "../../site-studio/sites"

export const STUDIO_MODULE = "myfySiteStudio"
const table = "myfy_studio_revision"
const publishedFields = ["published", "published_revision", "rollback_revision"] as const
type StoredRevision = Revision & { site: Site }

class SqlRevisions implements RevisionRepository {
  constructor(private readonly db: Knex) {}

  latest(site: Site) {
    return this.db<StoredRevision>(table).where({ site }).orderBy("revision", "desc").first("revision", "draft", ...publishedFields)
  }

  publicationAt(site: Site, revision: number) {
    return this.db<StoredRevision>(table).where({ site, revision }).first(...publishedFields)
  }

  async append(site: Site, row: Revision): Promise<boolean> {
    const inserted = await this.db<StoredRevision>(table).insert({ site, ...row })
      .onConflict(["site", "revision"]).ignore().returning("revision")
    return inserted.length === 1
  }

  async readPublished(site: Site): Promise<Design | null> {
    const row = await this.db<StoredRevision>(table).where({ site }).orderBy("revision", "desc").first("published")
    return row?.published ?? null
  }
}

export default class SiteStudioService {
  private readonly rows: SqlRevisions

  constructor({ manager }: { manager: EntityManager }) {
    this.rows = new SqlRevisions(manager.getKnex())
  }

  __joinerConfig() { return defineJoinerConfig(STUDIO_MODULE, { models: [] }) }
  async readState(site: Site) { return toAdminState(await this.rows.latest(site)) }
  readPublished(site: Site) { return this.rows.readPublished(site) }
  change(site: Site, command: Command) { return applyCommand(this.rows, site, command) }
}
