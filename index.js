/**
 * Host half of the GAP analyst plugin.
 *
 * The preset `gap-analyst-v5` compares the code of two or more systems that the
 * user picks in a window, so the choice must not live in the prompt. This half
 * owns that choice:
 *
 *  - `state` / `save` / `clear` on the POST route `/gap-analyst` — the window's
 *    only way in and out;
 *  - the `gap_targets` tool, mounted by the preset itself, which hands the
 *    systems of the CALLING session to the agent;
 *  - the repository list, read without modification from the SberTroika
 *    repository plugin's own settings file (`csdd-repositories.json`). Nothing
 *    here creates, edits, enables or disables a repository card: the settings
 *    page stays the one owner of that data.
 *
 * Rules this file keeps:
 *  - the choice belongs to one session; another session may compare different
 *    systems, and `lastUsed` is only a prefill suggestion, never an applied
 *    default;
 *  - a comparison needs at least two systems — one system has nothing to be
 *    compared against — and is capped so the table stays a table;
 *  - a repository is selectable only when its card has at least one enabled
 *    source, because a card with nothing enabled is not part of any run;
 *  - validation happens on the Host: the browser is not the authority on what
 *    the agent receives;
 *  - no secret ever reaches this file: the settings file it reads may carry Git
 *    credentials in its source URLs, so those URLs are reduced to a public form.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const ROUTE_PATH = '/gap-analyst'
const TARGETS_FILE = 'gap-targets.json'
const REPOSITORIES_FILE = 'csdd-repositories.json'
const PRESET_ID = 'gap-analyst-v5'
// The bundle that owns the repository cards and the tool that resolves their
// paths. The GAP preset cannot run without it, so `gap_targets` reports it
// together with the address a person can hand to an agent.
const REPOSITORIES_TOOL = 'csdd_repositories_prepare'
const REPOSITORIES_BUNDLE = 'dsh-csdd-analyst-v7'
const REPOSITORIES_URL = 'https://github.com/hubabuba2703/csdd-analyst-v7'
const SESSION_LIMIT = 50
const NAME_LIMIT = 120
const FOCUS_LIMIT = 500
const MIN_SYSTEMS = 2
const MAX_SYSTEMS = 8

/** The harness home this profile belongs to. */
function harnessHome() {
  const fromEnv = process.env.DSH_HOME
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return fromEnv.trim()
  return path.join(os.homedir(), '.dsh')
}

/** The file this plugin owns: one selected pair per session. */
function targetsFile() {
  return path.join(harnessHome(), TARGETS_FILE)
}

/** The repository plugin's settings file: read-only input for the window. */
function repositoriesFile() {
  return path.join(harnessHome(), REPOSITORIES_FILE)
}

/** The settings document, created on first read. */
function emptyTargets() {
  return { version: 1, sessions: {}, lastUsed: null }
}

/** Read one JSON file; a missing or damaged file yields the fallback. */
async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return null
  }
}

/** Replace one JSON file atomically. */
async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, file)
}

/** Keep only the shape this plugin understands. */
function normalizeTargets(document) {
  const base = emptyTargets()
  const source = document && typeof document.sessions === 'object' && document.sessions !== null ? document.sessions : base.sessions
  const sessions = {}
  for (const [key, value] of Object.entries(source)) {
    const entry = value && typeof value === 'object' ? value : {}
    sessions[key] = {
      ...entry,
      systems: Array.isArray(entry.systems) ? entry.systems : [],
      // A file written before the switch existed means "use the window".
      manual: entry.manual === true,
    }
  }
  const lastUsed = document && Array.isArray(document.lastUsed) ? document.lastUsed : null
  return { version: 1, sessions, lastUsed }
}

/** Remove userinfo that a source URL may carry, for any visible copy. */
function publicUrl(url) {
  const text = String(url ?? '').trim()
  if (text === '') return ''
  try {
    const parsed = new URL(text)
    parsed.username = ''
    parsed.password = ''
    return parsed.toString()
  } catch {
    return text.replace(/\/\/[^/@\s]*@/g, '//')
  }
}

/**
 * The repository cards the repository plugin keeps, reduced to what the window
 * needs. A card is selectable only when a source is enabled on it.
 */
export async function readCards() {
  const document = await readJson(repositoriesFile())
  const rows = document && Array.isArray(document.repositories) ? document.repositories : []
  const cards = []
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue
    const name = String(row.name ?? '').trim()
    if (name === '') continue
    const git = row.git && typeof row.git === 'object' ? row.git : {}
    const local = row.local && typeof row.local === 'object' ? row.local : {}
    const gitOn = git.enabled === true
    const localOn = local.enabled === true
    let detail = 'Источник не включён'
    let source = 'none'
    let where = ''
    let branch = ''
    if (gitOn) {
      branch = String(git.branch ?? '').trim()
      where = publicUrl(git.url)
      detail = `Git ${where}${branch === '' ? '' : ` · ${branch}`}`
      source = 'git'
    } else if (localOn) {
      where = String(local.path ?? '').trim()
      detail = `Локальная папка ${where}`
      source = 'local'
    }
    cards.push({
      id: String(row.id ?? ''),
      name,
      role: String(row.role ?? 'code'),
      enabled: gitOn || localOn,
      source,
      detail,
      /** The bare address the window prints: a Git URL or a folder path. */
      path: where,
      branch,
    })
  }
  return cards
}

/** One serialized mutation queue for the settings document. */
export function createStore() {
  let tail = Promise.resolve()
  return {
    read: async () => {
      await tail
      return normalizeTargets(await readJson(targetsFile()))
    },
    mutate: (change) => {
      const next = tail.then(async () => {
        const current = normalizeTargets(await readJson(targetsFile()))
        const updated = await change(current)
        await writeJson(targetsFile(), updated)
        return updated
      })
      tail = next.then(
        () => undefined,
        () => undefined,
      )
      return next
    },
  }
}

/** Accept only a plausible session identifier as a settings key. */
function cleanSessionId(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  return /^[A-Za-z0-9_.:-]{4,200}$/.test(text) ? text : ''
}

/**
 * Validate the systems submitted by the window against the current cards.
 * @param input - untrusted `systems` array.
 * @param cards - the cards the window was offered.
 * @returns two or more systems, each with at least one enabled repository.
 */
export function normalizeSystems(input, cards) {
  if (!Array.isArray(input) || input.length < MIN_SYSTEMS) throw new Error(`Нужно не меньше ${MIN_SYSTEMS} систем`)
  if (input.length > MAX_SYSTEMS) throw new Error(`Не больше ${MAX_SYSTEMS} систем`)
  const byName = new Map(cards.map((card) => [card.name, card]))
  const names = new Set()
  return input.map((raw, index) => {
    const source = raw && typeof raw === 'object' ? raw : {}
    const name = String(source.name ?? '').trim()
    if (name === '') throw new Error(`Не задано имя системы ${index + 1}`)
    if (name.length > NAME_LIMIT) throw new Error(`Имя системы ${index + 1} длиннее ${NAME_LIMIT} символов`)
    if (names.has(name.toLowerCase())) throw new Error('Имена систем должны различаться')
    names.add(name.toLowerCase())
    const reposIn = Array.isArray(source.repos) ? source.repos : []
    if (reposIn.length === 0) throw new Error(`В систему «${name}» не добавлен ни один репозиторий`)
    const used = new Set()
    const repos = reposIn.map((entry) => {
      const row = entry && typeof entry === 'object' ? entry : {}
      const repoName = String(row.name ?? '').trim()
      const card = byName.get(repoName)
      if (card === undefined) throw new Error(`Репозиторий «${repoName}» не найден во вкладке «Настройка репозиториев СберТройки»`)
      if (!card.enabled) throw new Error(`У репозитория «${repoName}» не включён ни один источник`)
      if (used.has(repoName)) throw new Error(`Репозиторий «${repoName}» добавлен в систему «${name}» дважды`)
      used.add(repoName)
      const focus = String(row.focus ?? '').trim() || card.name
      if (focus.length > FOCUS_LIMIT) throw new Error(`Подсказка репозитория «${repoName}» длиннее ${FOCUS_LIMIT} символов`)
      return { name: repoName, focus }
    })
    return { name, repos }
  })
}

/** Whether the bundle that resolves repository paths is mounted for this agent. */
export function repositoriesToolAvailable(tools, agent) {
  if (tools === undefined || tools === null || typeof tools.get !== 'function') return true
  try {
    return tools.get(REPOSITORIES_TOOL, agent) !== undefined
  } catch {
    return true
  }
}

/** The `problems` entry that names the missing bundle and where to get it. */
export function repositoriesProblem() {
  return {
    name: REPOSITORIES_BUNDLE,
    reason:
      'не установлен бандл «CSDD-аналитик v7» — нет инструмента csdd_repositories_prepare, ' +
      `поэтому пути к коду получить не из чего. Установи бандл csdd-analyst-v7 (${REPOSITORIES_URL}) ` +
      'и повтори прогон: переустанавливать GAP-бандл не нужно.',
  }
}

/** Report selected repositories that are no longer usable, without editing the pair. */
function cardProblems(systems, cards) {
  const byName = new Map(cards.map((card) => [card.name, card]))
  const problems = []
  for (const system of systems) {
    for (const repo of system.repos) {
      const card = byName.get(repo.name)
      if (card === undefined) {
        problems.push({ name: repo.name, reason: `Карточка репозитория «${repo.name}» удалена из настроек` })
        continue
      }
      if (!card.enabled) problems.push({ name: repo.name, reason: `У репозитория «${repo.name}» не включён ни один источник` })
    }
  }
  return problems
}

/** The settings operations the browser page may call. */
async function dispatch(ctx, store, method, args) {
  if (method === 'state') {
    const cards = await readCards()
    const sessionId = cleanSessionId(args.sessionId)
    const document = await store.read()
    const entry = sessionId === '' ? undefined : document.sessions[sessionId]
    return {
      presetId: PRESET_ID,
      cards,
      config: entry && Array.isArray(entry.systems) && entry.systems.length > 0 ? entry.systems : null,
      manual: entry !== undefined && entry.manual === true,
      lastUsed: document.lastUsed,
      updatedAt: entry ? String(entry.updatedAt ?? '') : '',
      files: { targets: targetsFile(), repositories: repositoriesFile() },
    }
  }
  if (method === 'save') {
    const sessionId = cleanSessionId(args.sessionId)
    if (sessionId === '') throw new Error('Не указана сессия')
    const cards = await readCards()
    const systems = normalizeSystems(args.systems, cards)
    const updatedAt = new Date().toISOString()
    const wantsManual = typeof args.manual === 'boolean' ? args.manual : null
    let manual = wantsManual === true
    await store.mutate((current) => {
      const previous = current.sessions[sessionId]
      // A save that says nothing about the switch keeps the current mode.
      manual = wantsManual === null ? previous !== undefined && previous.manual === true : wantsManual
      const sessions = { ...current.sessions, [sessionId]: { systems, manual, updatedAt } }
      const ordered = Object.entries(sessions).sort((left, right) => String(right[1]?.updatedAt ?? '').localeCompare(String(left[1]?.updatedAt ?? '')))
      return { version: 1, sessions: Object.fromEntries(ordered.slice(0, SESSION_LIMIT)), lastUsed: systems }
    })
    return { sessionId, systems, manual, updatedAt }
  }
  if (method === 'mode') {
    const sessionId = cleanSessionId(args.sessionId)
    if (sessionId === '') throw new Error('Не указана сессия')
    if (typeof args.manual !== 'boolean') throw new Error('Не указан ручной режим')
    const manual = args.manual
    const updatedAt = new Date().toISOString()
    await store.mutate((current) => {
      const previous = current.sessions[sessionId]
      // The switch changes its own field only: the systems the person saved
      // for this session must survive turning manual mode on or off.
      const entry = {
        ...(previous && typeof previous === 'object' ? previous : {}),
        systems: previous && Array.isArray(previous.systems) ? previous.systems : [],
        manual,
        updatedAt,
      }
      const sessions = { ...current.sessions, [sessionId]: entry }
      const ordered = Object.entries(sessions).sort((left, right) => String(right[1]?.updatedAt ?? '').localeCompare(String(left[1]?.updatedAt ?? '')))
      return { version: 1, sessions: Object.fromEntries(ordered.slice(0, SESSION_LIMIT)), lastUsed: current.lastUsed }
    })
    return { sessionId, manual, updatedAt }
  }
  if (method === 'clear') {
    const sessionId = cleanSessionId(args.sessionId)
    if (sessionId === '') throw new Error('Не указана сессия')
    await store.mutate((current) => {
      const sessions = { ...current.sessions }
      delete sessions[sessionId]
      return { version: 1, sessions, lastUsed: current.lastUsed }
    })
    return { sessionId, cleared: true }
  }
  throw new Error(`Неизвестная операция: ${method}`)
}

/** Read at most `limit` bytes of a request body. */
function readBody(request, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        request.destroy()
        reject(new Error('Слишком большой запрос'))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

/** Write one JSON response, never letting a second write reach the socket. */
function sendJson(response, status, value) {
  if (response.headersSent || response.writableEnded) return
  const body = Buffer.from(JSON.stringify(value), 'utf8')
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(body.length),
    'cache-control': 'no-store',
  })
  response.end(body)
}

/**
 * Answer one window request.
 *
 * A Node HTTP route, not a `WebResourceRoute`: the browser speaks POST here.
 */
function createHandler(ctx, store) {
  return async (request, response) => {
    try {
      const connection = ctx?.get?.('connection')
      if (connection !== undefined && connection !== null) {
        const rejection = connection.requestRejection({ headers: request.headers })
        if (rejection !== undefined) {
          sendJson(response, rejection, { error: { code: 'unauthorized', message: 'Требуется вход в панель' } })
          return
        }
      }
      if (request.method !== 'POST') {
        if (!response.headersSent) response.setHeader('allow', 'POST')
        sendJson(response, 405, { error: { code: 'method', message: 'Только POST' } })
        return
      }
      let payload
      try {
        payload = JSON.parse(await readBody(request))
      } catch {
        sendJson(response, 400, { error: { code: 'body', message: 'Некорректный JSON' } })
        return
      }
      const method = typeof payload?.method === 'string' ? payload.method : ''
      const args = payload?.args && typeof payload.args === 'object' ? payload.args : {}
      try {
        sendJson(response, 200, { ok: true, value: await dispatch(ctx, store, method, args) })
      } catch (error) {
        const message = error && error.message ? error.message : String(error)
        sendJson(response, 200, { ok: false, error: { code: 'operation', message } })
      }
    } catch (error) {
      const message = error && error.message ? error.message : String(error)
      sendJson(response, 500, { ok: false, error: { code: 'internal', message } })
    }
  }
}

/** Empty result for a session that has not chosen its systems yet. */
function notConfigured(sessionId) {
  return {
    configured: false,
    systems: [],
    problems: [],
    message:
      'Системы для GAP-анализа не заданы для этой сессии. Останови прогон и попроси пользователя открыть окно ' +
      '«Системы для GAP-анализа» (кнопка над полем ввода) и сохранить две или более систем с репозиториями. ' +
      'Сам системы не придумывай и репозитории не подменяй.',
  }
}

/** The answer for a session whose person sets systems and paths in the chat. */
function manualTargets() {
  return {
    configured: false,
    manual: true,
    systems: [],
    problems: [],
    message:
      'Ручной режим: системы и пути задаёт человек в чате. Спроси, какие репозитории сравнивать, и работай по ним; ' +
      'окно не требуется',
  }
}

/** Build the model-visible answer from the stored systems. */
function describeTargets(systems, cards) {
  const problems = cardProblems(systems, cards)
  const lines = systems.map((system, index) => {
    // The window names repositories only, so a hint equal to the name says nothing.
    const repos = system.repos.map((repo) => (repo.focus !== '' && repo.focus !== repo.name ? `${repo.name} (${repo.focus})` : repo.name)).join('; ')
    return `Система ${index + 1}: «${system.name}» — ${repos}`
  })
  lines.push(
    '',
    'Шаг дальше: вызови csdd_repositories_prepare и сопоставь выбранные репозитории с его sources по полю name.',
    'Если выбранный репозиторий отсутствует в sources, недоступен или у него не включён источник — останови прогон и назови его.',
  )
  if (problems.length > 0) lines.push('', 'Проблемы:', ...problems.map((problem) => `- ${problem.name}: ${problem.reason}`))
  return problems.length > 0 ? `ВНИМАНИЕ: часть источников недоступна, прогон нужно остановить.\n${lines.join('\n')}` : lines.join('\n')
}

/** Register the `gap_targets` tool the preset mounts. */
function registerTool(tools) {
  const store = createStore()
  const dispose = tools.register({
    name: 'gap_targets',
    description:
      'Return the systems this GAP-analysis session compares (two or more): the user-given name of each system and the ' +
      'repositories chosen for it, in the order the user set them. Call it as the first step of the run. When manual is ' +
      'true, the person names the systems and their repositories in the chat: ask which repositories to compare and ' +
      'use the answer as given, no window is needed. When configured is false, no systems are set for this session: ' +
      'stop and ask the user to fill the «Системы для GAP-анализа» window. Paths to the code are not returned here: ' +
      'resolve them with csdd_repositories_prepare by the repository name. If problems is not empty, stop the run.',
    // An object-rooted schema without arguments: DSH asserts the object root
    // (assertObjectJsonSchema), and a bare `{}` is rejected by that contract.
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['configured', 'message', 'systems', 'problems'],
        properties: {
          configured: { type: 'boolean' },
          manual: { type: 'boolean' },
          message: { type: 'string' },
          systems: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['name', 'repos'],
              properties: {
                name: { type: 'string' },
                repos: {
                  type: 'array',
                  items: {
                    type: 'object',
                    additionalProperties: false,
                    required: ['name', 'focus'],
                    properties: { name: { type: 'string' }, focus: { type: 'string' } },
                  },
                },
              },
            },
          },
          problems: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['name', 'reason'],
              properties: { name: { type: 'string' }, reason: { type: 'string' } },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    execute: async (_input, exec) => {
      const sessionId = exec && exec.agent && exec.agent.session ? String(exec.agent.session.id ?? '') : ''
      if (sessionId === '') throw new Error('gap_targets вызывается только из сессии агента')
      const document = await store.read()
      const entry = document.sessions[sessionId]
      // Manual mode wins over a stored window choice: the person sets the
      // systems in the chat, so the window's data is not what the run uses.
      if (entry !== undefined && entry.manual === true) return manualTargets()
      if (!entry || !Array.isArray(entry.systems) || entry.systems.length < MIN_SYSTEMS) return notConfigured(sessionId)
      const cards = await readCards()
      const problems = cardProblems(entry.systems, cards)
      if (!repositoriesToolAvailable(tools, exec && exec.agent)) {
        problems.push(repositoriesProblem())
      }
      return {
        configured: true,
        systems: entry.systems,
        problems,
        message: describeTargets(entry.systems, cards),
      }
    },
    presentCall: () => ({ card: 'generic', title: 'Системы для GAP-анализа', kind: 'other' }),
    timeoutMs: 30000,
  })
  return () => dispose()
}

/**
 * Mount one half of the plugin.
 *
 * The bundle's Host row (no `config`) answers the window; the preset mounts the
 * same package with `config.role = 'tool'`, so `gap_targets` exists only for the
 * sessions that need it.
 */
export function apply(ctx, config) {
  const role = config && config.role === 'tool' ? 'tool' : 'host'
  if (role === 'tool') {
    ctx.inject(['tools'], (toolCtx) => toolCtx.effect(() => registerTool(toolCtx.tools)))
    return
  }
  const store = createStore()
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({ kind: 'exact', path: ROUTE_PATH, handler: createHandler(webCtx, store) }))
  })
}

/** The Cordis plugin name. */
export const name = 'dsh-gap-analyst-v5'
