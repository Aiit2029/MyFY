import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import { MailpitNotificationService } from "./service"

export default ModuleProvider(Modules.NOTIFICATION, {
  services: [MailpitNotificationService],
})
