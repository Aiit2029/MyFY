import { model } from "@medusajs/framework/utils"

export default model.define("myfy_studio_revision", {
  site: model.text().primaryKey(),
  revision: model.number().primaryKey(),
  draft: model.json().nullable(),
  published: model.json().nullable(),
  published_revision: model.number().nullable(),
  rollback_revision: model.number().nullable(),
})
