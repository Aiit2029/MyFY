import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules, ProductStatus } from "@medusajs/framework/utils"
import { createProductsWorkflow, createSalesChannelsWorkflow } from "@medusajs/medusa/core-flows"

export default async function seedTeamLab({container}:ExecArgs) {
  const url = new URL(process.env.DATABASE_URL || "about:blank")
  if (process.env.TEAM_ACCESS_LAB !== "1" || process.env.TEAM_ACCESS_ORIGIN !== "http://127.0.0.1:4920" || process.env.ALIPAY_ENABLED !== "false" || url.host !== "127.0.0.1:55439" || url.pathname !== "/myfy_team_lab") throw Error("Team lab only")
  const database=container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const result=await database.raw("select current_database() as name,host(inet_server_addr()) as host,inet_server_port() as port")
  const actual=result.rows[0]; if(actual.name!=="myfy_team_lab"||actual.host!=="127.0.0.1"||actual.port!==55439)throw Error("Unexpected database")
  const users=container.resolve(Modules.USER), auth=container.resolve(Modules.AUTH), email="owner@studio.test"
  const password=process.env.TEAM_LAB_OWNER_PASSWORD;if(!password||password.length<15)throw Error("Lab owner credential required")
  let [owner]=await users.listUsers({email}); if(!owner)owner=await users.createUsers({email,first_name:"Lab",last_name:"Owner"})
  const ids=await auth.listProviderIdentities({provider:"emailpass",entity_id:email})
  if(!ids.length) { const identity=await auth.register("emailpass",{body:{email,password}});if(!identity.success||!identity.authIdentity)throw Error("Lab user unavailable");await auth.updateAuthIdentities({id:identity.authIdentity.id,app_metadata:{user_id:owner.id}}) }
  else if(ids.length!==1||!ids[0].auth_identity_id||(await auth.retrieveAuthIdentity(ids[0].auth_identity_id)).app_metadata?.user_id!==owner.id)throw Error("Unexpected lab owner")
  const channels=container.resolve(Modules.SALES_CHANNEL), products=container.resolve(Modules.PRODUCT), orders=container.resolve(Modules.ORDER)
  for(const [site,name,title] of [["north","Forlz North","Meridian Dining Pendant"],["craft","Forlz Craft","Kiln Stoneware Table Lamp"],["fixture-third","QA · Third site","Isolated Sample Product"]]) {
    const internalName=`TEAM LAB ${site}`; let [channel]=await channels.listSalesChannels({name:internalName})
    if(!channel){ const response=await createSalesChannelsWorkflow(container).run({input:{salesChannelsData:[{name:internalName}]}});channel=response.result[0] }
    const registration=await database("myfy_team_site").where({id:site}).first("channel_id")
    if(registration && registration.channel_id!==channel.id)throw Error("Unexpected lab site")
    if(!registration)await database("myfy_team_site").insert({id:site,name,channel_id:channel.id})
    const handle=`team-fixture-${site}`; const existing=await products.listProducts({handle}); if(!existing.length)await createProductsWorkflow(container).run({input:{products:[{title,handle,status:ProductStatus.DRAFT,options:[{title:"Default",values:["Standard"]}],sales_channels:[{id:channel.id}]}]}})
    const contact=`team-fixture-${site}@example.invalid`
    if(!await database("order").where({sales_channel_id:channel.id,email:contact}).whereNull("deleted_at").first("id"))await orders.createOrders({sales_channel_id:channel.id,currency_code:"usd",email:contact,status:"pending",no_notification:true,items:[{title,quantity:1,unit_price:10}],metadata:{fixture:"myfy-team-lab-v1"}})
  }
  console.log("Three synthetic sites and their sample records ready. No payment or email requested.")
}
