import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261201000000 extends Migration {
  async up(): Promise<void> {
    this.addSql(`create table myfy_team_site (
      id text primary key, name text not null, channel_id text not null unique references sales_channel(id)
    )`)
    this.addSql(`create table myfy_team_staff (
      id text primary key, name text not null, email text not null unique check (email = lower(trim(email))),
      password_hash text not null, version integer not null default 1 check (version > 0),
      created_at timestamptz not null default current_timestamp
    )`)
    this.addSql(`create table myfy_team_grant (
      staff_id text not null references myfy_team_staff(id) on delete cascade,
      site_id text not null references myfy_team_site(id) on delete cascade,
      role text not null check (role in ('viewer','catalog','orders')), primary key (staff_id, site_id)
    )`)
    this.addSql(`create table myfy_team_session (
      token_hash text primary key check (length(token_hash) = 64), staff_id text not null references myfy_team_staff(id) on delete cascade,
      expires_at timestamptz not null, created_at timestamptz not null default current_timestamp, revoked_at timestamptz
    )`)
    this.addSql(`create index myfy_team_session_expiry on myfy_team_session (expires_at)`)
    this.addSql(`create table myfy_team_login_bucket (
      bucket_key text not null, window_id bigint not null, attempts integer not null check (attempts > 0), primary key (bucket_key, window_id)
    )`)
    this.addSql(`create index myfy_team_bucket_window on myfy_team_login_bucket (window_id)`)
    this.addSql(`create table myfy_team_audit (
      id text primary key, action text not null, actor_id text not null, staff_id text not null, site_id text,
      version integer, created_at timestamptz not null default current_timestamp
    )`)
  }

  async down(): Promise<void> {
    for (const table of ["myfy_team_audit", "myfy_team_login_bucket", "myfy_team_session", "myfy_team_grant", "myfy_team_staff", "myfy_team_site"]) {
      this.addSql(`drop table ${table}`)
    }
  }
}
