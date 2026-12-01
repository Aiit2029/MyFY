import { Module } from "@medusajs/framework/utils"
import SiteStudioService, { STUDIO_MODULE } from "./service"

export default Module(STUDIO_MODULE, { service: SiteStudioService })
