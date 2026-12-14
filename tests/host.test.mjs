// Verification for the dsh-gap-analyst-v5 host half: card reading, validation,
// the per-session settings round trip and the csdd-analyst-v7 dependency guard.
// Runs against a temporary DSH_HOME.
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const home = await mkdtemp(path.join(os.tmpdir(), 'gap-analyst-test-'))
process.env.DSH_HOME = home
const module = await import(new URL('../index.js', import.meta.url).href)

const failures = []
function check(name, condition, detail) {
  if (condition) {
    console.log(`ok   ${name}`)
  } else {
    failures.push(`${name}${detail === undefined ? '' : ` — ${detail}`}`)
    console.log(`FAIL ${name}${detail === undefined ? '' : ` — ${detail}`}`)
  }
}
function throws(name, action, fragment) {
  try {
    action()
    check(name, false, 'no error thrown')
  } catch (error) {
    const message = String(error && error.message ? error.message : error)
    check(name, message.includes(fragment), message)
  }
}

await mkdir(home, { recursive: true })
const repositories = {
  version: 2,
  git: { engine: 'bundled', server: 'https://git.example', cacheDir: path.join(home, 'cache'), exclusions: ['node_modules'] },
  repositories: [
    {
      id: 'card-git',
      name: 'pdk',
      role: 'code',
      git: { enabled: true, url: 'https://user:secret@git.example/tkp3/pdk', branch: 'main', status: 'ok' },
      local: { enabled: false, path: '', status: 'disabled' },
    },
    {
      id: 'card-local',
      name: 'tkp2nsi',
      role: 'code',
      git: { enabled: false, url: '', branch: '', status: 'disabled' },
      local: { enabled: true, path: 'C:/work/tkp2nsi', status: 'ok' },
    },
    {
      id: 'card-off',
      name: 'legacy',
      role: 'code',
      git: { enabled: false, url: '', branch: '', status: 'disabled' },
      local: { enabled: false, path: '', status: 'disabled' },
    },
  ],
}
await writeFile(path.join(home, 'csdd-repositories.json'), JSON.stringify(repositories, null, 2), 'utf8')

// 1. Cards.
const cards = await module.readCards()
check('cards: three cards read', cards.length === 3, String(cards.length))
const pdk = cards.find((card) => card.name === 'pdk')
check('cards: git card enabled with git source', Boolean(pdk) && pdk.enabled && pdk.source === 'git', JSON.stringify(pdk))
check('cards: credentials stripped from the visible URL', Boolean(pdk) && !pdk.detail.includes('secret') && pdk.detail.includes('git.example'), pdk && pdk.detail)
check('cards: branch shown as a bare value', Boolean(pdk) && !pdk.detail.includes('ветка') && pdk.detail === 'Git https://git.example/tkp3/pdk · main', pdk && pdk.detail)
check('cards: bare path published for the window', Boolean(pdk) && pdk.path === 'https://git.example/tkp3/pdk' && pdk.branch === 'main', JSON.stringify(pdk))
const localCard = cards.find((card) => card.name === 'tkp2nsi')
check('cards: local-only card enabled', Boolean(localCard) && localCard.enabled && localCard.source === 'local', JSON.stringify(localCard))
check('cards: local folder published as the path', Boolean(localCard) && localCard.path === 'C:/work/tkp2nsi', JSON.stringify(localCard))
const offCard = cards.find((card) => card.name === 'legacy')
check('cards: card without a source is not selectable', Boolean(offCard) && offCard.enabled === false && offCard.source === 'none', JSON.stringify(offCard))
check('cards: card without a source has no path', Boolean(offCard) && offCard.path === '', JSON.stringify(offCard))

// 2. Validation.
const goodPair = [
  { name: 'ТКП-3', repos: [{ name: 'pdk', focus: 'терминальное ПО' }] },
  { name: 'ТКП-2', repos: [{ name: 'tkp2nsi', focus: '' }] },
]
const goodThree = [...goodPair, { name: 'ТКП-1', repos: [{ name: 'tkp2nsi' }] }]
const normalized = module.normalizeSystems(goodPair, cards)
check('validate: two systems accepted', normalized.length === 2 && normalized[0].name === 'ТКП-3')
check('validate: empty focus falls back to the card name', normalized[1].repos[0].focus === 'tkp2nsi', normalized[1].repos[0].focus)
const three = module.normalizeSystems(goodThree, cards)
check('validate: three systems accepted in order', three.length === 3 && three[2].name === 'ТКП-1' && three[2].repos[0].name === 'tkp2nsi', JSON.stringify(three.map((system) => system.name)))
const eight = module.normalizeSystems([...Array(8).keys()].map((index) => ({ name: `S${index}`, repos: [{ name: 'pdk' }] })), cards)
check('validate: eight systems accepted', eight.length === 8)
throws('validate: one system rejected', () => module.normalizeSystems([goodPair[0]], cards), 'не меньше 2')
throws('validate: nine systems rejected', () => module.normalizeSystems([...Array(9).keys()].map((index) => ({ name: `S${index}`, repos: [{ name: 'pdk' }] })), cards), 'Не больше 8')
throws('validate: empty name rejected', () => module.normalizeSystems([{ name: '  ', repos: [{ name: 'pdk' }] }, goodPair[1]], cards), 'имя системы 1')
throws('validate: duplicate names rejected', () => module.normalizeSystems([{ name: 'А', repos: [{ name: 'pdk' }] }, { name: 'а', repos: [{ name: 'tkp2nsi' }] }], cards), 'различаться')
throws('validate: empty system rejected', () => module.normalizeSystems([{ name: 'А', repos: [] }, goodPair[1]], cards), 'ни один репозиторий')
throws('validate: unknown repository rejected', () => module.normalizeSystems([{ name: 'А', repos: [{ name: 'nope' }] }, goodPair[1]], cards), 'не найден')
throws('validate: disabled repository rejected', () => module.normalizeSystems([{ name: 'А', repos: [{ name: 'legacy' }] }, goodPair[1]], cards), 'не включён')
throws('validate: duplicate repository rejected', () => module.normalizeSystems([{ name: 'А', repos: [{ name: 'pdk' }, { name: 'pdk' }] }, goodPair[1]], cards), 'дважды')
throws('validate: long focus rejected', () => module.normalizeSystems([{ name: 'А', repos: [{ name: 'pdk', focus: 'x'.repeat(501) }] }, goodPair[1]], cards), 'Подсказка')

// 3. Settings round trip.
const store = module.createStore()
const empty = await store.read()
check('store: empty document', Object.keys(empty.sessions).length === 0 && empty.lastUsed === null)
await store.mutate((current) => ({ ...current, sessions: { 'session-1': { systems: goodPair, updatedAt: '2026-12-10T10:00:00.000Z' } }, lastUsed: goodPair }))
const afterSave = await store.read()
check('store: session pair persisted', afterSave.sessions['session-1'].systems[0].name === 'ТКП-3')
check('store: lastUsed persisted', Array.isArray(afterSave.lastUsed) && afterSave.lastUsed.length === 2)
const raw = JSON.parse(await readFile(path.join(home, 'gap-targets.json'), 'utf8'))
check('store: file written as versioned JSON', raw.version === 1 && raw.sessions['session-1'].systems.length === 2)

// 4. Damaged settings file must not break the read.
await writeFile(path.join(home, 'gap-targets.json'), '{ broken', 'utf8')
const recovered = await store.read()
check('store: damaged file recovers to an empty document', Object.keys(recovered.sessions).length === 0)

// 5. Dependency guard: the preset cannot resolve paths without csdd-analyst-v7.
check('dependency: unknown tool registry raises no false alarm', module.repositoriesToolAvailable(undefined, undefined) === true)
check('dependency: csdd_repositories_prepare present', module.repositoriesToolAvailable({ get: () => ({ name: 'csdd_repositories_prepare' }) }, { id: 'session-1' }) === true)
check('dependency: csdd_repositories_prepare absent', module.repositoriesToolAvailable({ get: () => undefined }, { id: 'session-1' }) === false)
check(
  'dependency: a failing lookup is not a verdict',
  module.repositoriesToolAvailable(
    {
      get: () => {
        throw new Error('registry unavailable')
      },
    },
    undefined,
  ) === true,
)
check(
  'dependency: the lookup asks for the repository tool',
  (() => {
    const asked = []
    module.repositoriesToolAvailable({ get: (name) => (asked.push(name), undefined) }, undefined)
    return asked.length === 1 && asked[0] === 'csdd_repositories_prepare'
  })(),
)

const problem = module.repositoriesProblem()
check('dependency: problem names the missing bundle', problem.name === 'dsh-csdd-analyst-v7', problem.name)
check('dependency: problem names the missing tool', problem.reason.includes('csdd_repositories_prepare'), problem.reason)
check(
  'dependency: problem carries the repository address',
  problem.reason.includes('https://github.com/hubabuba2703/csdd-analyst-v7'),
  problem.reason,
)
check('dependency: problem says the GAP bundle need not be reinstalled', problem.reason.includes('переустанавливать'), problem.reason)

// 6. Manual mode: the stored switch, the /gap-analyst route and the tool answer.
const { Readable } = await import('node:stream')

/** Mount the Host half over a fake web server and post one window request. */
function createRoute() {
  let handler = null
  const webServer = {
    register: (descriptor) => {
      handler = descriptor.handler
      return () => {}
    },
  }
  module.apply(
    {
      get: () => undefined,
      inject: (_names, callback) => callback({ webServer, effect: (effect) => effect() }),
    },
    {},
  )
  return async (payload) => {
    const request = Readable.from([Buffer.from(JSON.stringify(payload), 'utf8')])
    request.method = 'POST'
    request.headers = { 'content-type': 'application/json' }
    const response = {
      status: 0,
      body: '',
      headersSent: false,
      writableEnded: false,
      setHeader() {},
      writeHead(status) {
        this.status = status
        this.headersSent = true
      },
      end(body) {
        this.body = body === undefined ? '' : String(body)
        this.writableEnded = true
      },
    }
    await handler(request, response)
    return JSON.parse(response.body)
  }
}

/** Mount the tool half over a fake tool registry and return `gap_targets`. */
function captureTool() {
  let definition = null
  const tools = {
    register: (candidate) => {
      definition = candidate
      return () => {}
    },
    // The dependency guard must see the repository tool as mounted.
    get: () => ({ name: 'csdd_repositories_prepare' }),
  }
  module.apply({ inject: (_names, callback) => callback({ tools, effect: (effect) => effect() }) }, { role: 'tool' })
  return definition
}

const post = createRoute()

// A record written before the switch existed reads as manual: false.
await writeFile(
  path.join(home, 'gap-targets.json'),
  JSON.stringify(
    { version: 1, sessions: { 'session-old': { systems: goodPair, updatedAt: '2026-12-11T10:00:00.000Z' } }, lastUsed: null },
    null,
    2,
  ),
  'utf8',
)
const legacy = await store.read()
check('manual: legacy record reads manual false', legacy.sessions['session-old'].manual === false, JSON.stringify(legacy.sessions['session-old']))
check('manual: legacy record keeps its systems', legacy.sessions['session-old'].systems.length === 2, JSON.stringify(legacy.sessions['session-old']))

// The switch is stored without taking the systems away.
const switched = await post({ method: 'mode', args: { sessionId: 'session-old', manual: true } })
check('manual: mode answers with the new value', switched.ok === true && switched.value.manual === true && switched.value.sessionId === 'session-old', JSON.stringify(switched))
const afterMode = await store.read()
check('manual: mode keeps the saved systems', afterMode.sessions['session-old'].systems.length === 2 && afterMode.sessions['session-old'].systems[0].name === 'ТКП-3', JSON.stringify(afterMode.sessions['session-old']))
check('manual: mode stores the switch', afterMode.sessions['session-old'].manual === true, JSON.stringify(afterMode.sessions['session-old']))

// A session without systems gets a record with an empty list.
const created = await post({ method: 'mode', args: { sessionId: 'session-manual', manual: true } })
const createdDoc = await store.read()
check(
  'manual: mode creates a record with empty systems',
  created.ok === true && Array.isArray(createdDoc.sessions['session-manual'].systems) && createdDoc.sessions['session-manual'].systems.length === 0,
  JSON.stringify(createdDoc.sessions['session-manual']),
)

// `state` reports the switch; `save` takes it together with the systems.
const stateAnswer = await post({ method: 'state', args: { sessionId: 'session-manual' } })
check('manual: state returns manual', stateAnswer.ok === true && stateAnswer.value.manual === true, JSON.stringify(stateAnswer.value))
check('manual: state without systems has no config', stateAnswer.value.config === null, JSON.stringify(stateAnswer.value.config))
const savedAnswer = await post({ method: 'save', args: { sessionId: 'session-manual', systems: goodPair, manual: false } })
const afterSecondSave = await store.read()
check(
  'manual: save takes manual with the systems',
  savedAnswer.ok === true && afterSecondSave.sessions['session-manual'].manual === false && afterSecondSave.sessions['session-manual'].systems.length === 2,
  JSON.stringify(afterSecondSave.sessions['session-manual']),
)

// The tool branch: manual wins over stored systems, an absent record keeps the old answer.
const tool = captureTool()
check(
  'manual: output schema allows optional manual',
  tool.output.schema.properties.manual?.type === 'boolean' && !tool.output.schema.required.includes('manual'),
  JSON.stringify(tool.output.schema.required),
)
const manualAnswer = await tool.execute({}, { agent: { session: { id: 'session-old' } } })
check(
  'manual: gap_targets returns manual true without systems',
  manualAnswer.configured === false && manualAnswer.manual === true && Array.isArray(manualAnswer.systems) && manualAnswer.systems.length === 0,
  JSON.stringify(manualAnswer),
)
check(
  'manual: gap_targets asks the person for repositories',
  manualAnswer.message.includes('Ручной режим') && manualAnswer.message.includes('репозитории'),
  manualAnswer.message,
)
const absentAnswer = await tool.execute({}, { agent: { session: { id: 'session-absent' } } })
check(
  'manual: gap_targets without a record keeps the old answer',
  absentAnswer.configured === false && absentAnswer.manual === undefined && absentAnswer.message.includes('не заданы'),
  JSON.stringify(absentAnswer),
)

console.log('')
if (failures.length === 0) {
  console.log('ALL CHECKS PASSED')
} else {
  console.log(`FAILURES (${failures.length}):`)
  for (const failure of failures) console.log(`- ${failure}`)
  process.exitCode = 1
}
