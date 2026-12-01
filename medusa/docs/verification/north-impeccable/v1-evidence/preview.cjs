const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const net = require('node:net')
const http = require('node:http')
const {spawn,spawnSync} = require('node:child_process')
const {createFixture} = require('./fixture-server.cjs')
const {origin,backend,authorize,policy} = require('./preview-policy.cjs')

const source = path.resolve(__dirname,'../../../storefront')
const runtime = path.join(__dirname,'.runtime')
const deps = path.join(runtime,'node_modules')
const webpack = process.argv.includes('--webpack')
const host = '127.0.0.1'
const env = {NODE_ENV:'production', NEXT_TELEMETRY_DISABLED:'1', NO_COLOR:'1',PORT:'4818',NEXT_DIST_DIR:'.next',NEXT_PUBLIC_SHOP_THEME:'forlz-north',NEXT_PUBLIC_DEFAULT_REGION:'us',NEXT_PUBLIC_BASE_URL:origin,NEXT_PUBLIC_MEDUSA_BACKEND_URL:backend, MEDUSA_BACKEND_URL:backend, NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY:'north-preview-no-credentials'}
for (const key of ['SystemRoot','WINDIR','ComSpec','PATHEXT','Path','PATH','NUMBER_OF_PROCESSORS','PROCESSOR_ARCHITECTURE']) if (process.env[key]) env[key]=process.env[key]
const tmp = path.join(runtime,'temp')
const homedir = path.join(runtime,'profile')
fs.mkdirSync(tmp,{recursive:true})
fs.mkdirSync(homedir,{recursive:true})
Object.assign(env,{TEMP:tmp,TMP:tmp,TMPDIR:tmp,HOME:homedir,USERPROFILE:homedir,LOCALAPPDATA:homedir,APPDATA:homedir})

function freshSnapshot() {
  fs.mkdirSync(deps,{recursive:true})
  if (!fs.existsSync(path.join(deps,'next','dist','bin','next'))) {
    const copied = spawnSync('robocopy',[path.join(source,'node_modules'),deps,'/E','/XJ','/COPY:DAT','/MT:12','/R:1','/W:1','/NFL','/NDL','/NP','/NJH','/NJS','/XD','.tmp','.cache'],{stdio:'inherit',windowsHide:true})
    if (copied.error || copied.status == null || copied.status >= 8) throw Error('Could not copy already-installed dependencies into private runtime')
  }
  const project = fs.mkdtempSync(path.join(runtime,'candidate-'))
  const dependencyManifest = JSON.parse(fs.readFileSync(path.join(source,'package-lock.json'),'utf8'))
  const privateVersion = JSON.parse(fs.readFileSync(path.join(deps,'next','package.json'),'utf8')).version
  if (privateVersion !== dependencyManifest.packages?.['node_modules/next']?.version) throw Error('Private dependency copy differs from storefront dependency lock')
  const copied = []
  const copy = (from,to,relative) => {
    const stat = fs.lstatSync(from)
    if (stat.isSymbolicLink() || /^\.env(?:$|\.)/i.test(path.basename(from))) throw Error(`Not copying linked or credential source: ${relative}`)
    if (stat.isDirectory()) {
      fs.mkdirSync(to,{recursive:true})
      for (const child of fs.readdirSync(from)) copy(path.join(from,child),path.join(to,child),`${relative}/${child}`)
      return
    }
    const contents = fs.readFileSync(from)
    fs.writeFileSync(to,contents)
    copied.push({file:relative,sha256:crypto.createHash('sha256').update(contents).digest('hex')})
  }
  for (const relative of ['package.json','package-lock.json','next.config.js','next-env.d.ts','tsconfig.json','tailwind.config.js','postcss.config.js','check-env-variables.js','src','public','scripts/check-theme.mjs']) {
    fs.mkdirSync(path.dirname(path.join(project,relative)),{recursive:true})
    copy(path.join(source,relative),path.join(project,relative),relative)
  }
  if (webpack) fs.symlinkSync(deps,path.join(project,'node_modules'), 'junction')
  else {
    const dependencyCopy = spawnSync('robocopy',[deps,path.join(project,'node_modules'),'/E','/XJ','/COPY:DAT','/MT:16','/R:1','/W:1','/NFL','/NDL','/NP','/NJH','/NJS','/XD','.tmp','.cache'],{stdio:'inherit',windowsHide:true})
    if (dependencyCopy.error || dependencyCopy.status == null || dependencyCopy.status >= 8) throw Error('Could not create private in-project dependency tree for default Turbopack build')
  }
  fs.writeFileSync(path.join(project,'source-manifest.json'),JSON.stringify({copied_at:new Date().toISOString(),files:copied},null,2))
  return project
}

function activeCandidate() {
  const name = fs.readFileSync(path.join(runtime,'active-candidate.txt'),'utf8').trim()
  if (!/^candidate-[A-Za-z0-9]+$/.test(name)) throw Error('Invalid candidate marker')
  const project = path.join(runtime,name)
  if (!fs.existsSync(path.join(project,'.next','BUILD_ID'))) throw Error('Candidate does not have a completed production build')
  return project
}

function childRun(command,cwd,stdio = 'inherit') {
  return spawn(process.execPath,command,{cwd,env,stdio,windowsHide:true})
}

const exited = child => new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',code=>code === 0 ? resolve() : reject(Error(`Child exited: ${code}`)))})
const listen = (server,port) => new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve)})

async function build() {
  const free = net.createServer()
  await listen(free,4818)
  const fixture = createFixture()
  try {
    await listen(fixture,4819)
    const project = freshSnapshot()
    await exited(childRun(['check-env-variables.js'],project))
    await exited(childRun([path.join(project,'node_modules','next','dist','bin','next'),'build',...(webpack?['--webpack']:[])],project))
    if (!fs.existsSync(path.join(project,'.next','BUILD_ID'))) throw Error('Missing BUILD_ID')
    fs.writeFileSync(path.join(runtime,'active-candidate.txt'),path.basename(project))
    console.log('BUILT',path.basename(project),fs.readFileSync(path.join(project,'.next','BUILD_ID'),'utf8'))
  } finally { free.close(); if (fixture.listening) fixture.close() }
}

async function serve() {
  const project = activeCandidate()
  for (const key of Object.keys(process.env)) if (!Object.hasOwn(env,key)) delete process.env[key]
  Object.assign(process.env,env)
  process.chdir(project)
  const fixture = createFixture()
  await listen(fixture,4819)
  let app
  const nextServer = http.createServer(async (request,response) => {
    const status = authorize(request)
    response.setHeader('Content-Security-Policy',policy)
    response.setHeader('Referrer-Policy','no-referrer')
    response.setHeader('X-Content-Type-Options','nosniff')
    if (status !== 200) {
      response.writeHead(status,{'content-type':'text/plain; charset=utf-8','cache-control':'no-store',Allow:'GET, HEAD'})
      return response.end('Read-only North preview. Only the catalog, product displays and public information pages are available.')
    }
    if (!app) {response.writeHead(503,{'Retry-After':'1'}); return response.end('Starting local production build.')}
    delete request.headers.cookie
    try { await app.getRequestHandler()(request,response) }
    catch(error) {console.error(error.message);if(!response.headersSent)response.writeHead(500);response.end()}
  })
  try {
    await listen(nextServer,4818)
    const next = require(path.join(project,'node_modules','next'))
    const prepared = next({dev:false,dir:project,hostname:host,port:4818,httpServer:nextServer})
    await prepared.prepare()
    app = prepared
    console.log('READY',origin+'/us','fixture',backend,'build',fs.readFileSync(path.join(project,'.next','BUILD_ID'),'utf8'))
  } catch(error) { if(nextServer.listening)nextServer.close();fixture.close();throw error }
}

const action = process.argv[2]
if (!['build','serve'].includes(action)) { console.error('Usage: node preview.cjs build | serve'); process.exitCode=2 }
else (action === 'build' ? build() : serve()).catch(error=>{console.error(error.message || error);process.exitCode=1})
