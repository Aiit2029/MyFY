import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261130000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table "myfy_studio_revision" (
      "site" text not null check ("site" in ('north', 'craft')),
      "revision" integer not null check ("revision" > 0),
      "draft" jsonb null, "published" jsonb null,
      "published_revision" integer null, "rollback_revision" integer null,
      "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null,
      primary key ("site", "revision"),
      check ("published_revision" is null or "published_revision" between 1 and "revision"),
      check ("rollback_revision" is null or ("published_revision" is not null and "rollback_revision" between 0 and "published_revision" - 1)),
      check (("published" is null) = ("published_revision" is null))
    );`)
    this.addSql(`create index "IDX_myfy_studio_revision_deleted_at" on "myfy_studio_revision" ("deleted_at") where "deleted_at" is null;`)
  }

  async down(): Promise<void> {
    this.addSql(`drop table "myfy_studio_revision";`)
  }
}
