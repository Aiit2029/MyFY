const { resolve } = require('node:path')
const { MikroORM } = require('@medusajs/framework/mikro-orm/postgresql')
const { Migrator } = require('@medusajs/framework/mikro-orm/migrations')

const name = 'Migration20261130000000'

async function main() {
  const mode = process.argv[2]
  const url = new URL(process.env.DATABASE_URL)
  const database = url.pathname.slice(1)
  const live = mode === '--apply' && url.hostname === 'postgres' && database === 'myfy'
  const rehearsal = mode === '--rehearse' && ['postgres', '127.0.0.1'].includes(url.hostname) && /^myfy_merge_test_[a-f0-9]{12,32}$/.test(database)
  if (process.argv.length !== 3 || (!live && !rehearsal) || process.env.MYFY_CHECKOUT_PAUSED !== 'true' || process.env.ALIPAY_ENABLED !== 'false' || process.env.TEAM_ACCESS_ENABLED !== 'false') throw Error('Wrong migration target or release profile')
  const BaseMigration = require(resolve(process.cwd(), 'src/modules/site-studio/migrations', name))[name]
  const orm = await MikroORM.init({ clientUrl: url.href, entities: [], discovery: { warnWhenNoEntities: false }, ensureDatabase: false, allowGlobalContext: true,
    extensions: [Migrator], migrations: { migrationsList: [{ name, class: BaseMigration }], snapshot: false, disableForeignKeys: false, transactional: true, allOrNothing: true }, debug: false, logger: () => {} })
  try {
    const query = text => orm.em.getConnection().execute(text)
    if ((await query('select current_database() as db'))[0].db !== database) throw Error('Wrong database')
    const exists = async () => (await query("select to_regclass('public.myfy_studio_revision') is not null as present"))[0].present
    const applied = async () => (await orm.migrator.getExecutedMigrations()).filter(item => item.name === name).length
    if (Number(await exists()) !== await applied()) throw Error('Migration history and schema differ')
    if (!await exists()) {
      const pending = await orm.migrator.getPendingMigrations()
      if (pending.length !== 1 || pending[0].name !== name) throw Error('Unexpected migration plan')
      await orm.migrator.up({ migrations: [name] })
    }
    if (!await exists() || await applied() !== 1 || !(await query("select to_regclass('public.\"IDX_myfy_studio_revision_deleted_at\"') is not null as present"))[0].present) throw Error('Migration verification failed')
    console.log('OWNER_STUDIO_SCHEMA_VERIFIED')
  } finally { await orm.close(true) }
}

main().catch(error => { console.error('Owner studio migration did not pass:', error.name, error.code || ''); process.exitCode = 1 })
