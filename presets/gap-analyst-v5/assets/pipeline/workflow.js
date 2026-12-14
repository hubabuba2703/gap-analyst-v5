// Конвейер сверки атомарных функциональных требований ТЗ с кодом каждой системы из окна.
// Часть пресета gap-analyst-v2; запускается инструментом workflow (см. skills/tz-coverage-table/SKILL.md).
//
// args: {
//   atoms: [{ id, punkt, section, title, quote, order }],   // атомарные требования в порядке ТЗ
//   projects: { system1: { label, column, repos: [{ name, path, focus }] },
//               system2: { ... }, system3: { ... } },  // системы из окна (2 и более), пути из csdd_repositories_prepare
//   chunkSize?: number,                                     // атомов на одного верификатора (по умолч. 7)
//   waveSize?: number                                       // сабагентов в одной волне (по умолч. 6)
// }
// return: { stats, atoms: [{...atom, verdicts: { <projectKey>: { status, basis, evidence } }}], corrections }

const atoms = (args && args.atoms) || []
const projects = (args && args.projects) || {}
const chunkSize = Math.max(3, ((args && args.chunkSize) || 8) | 0)
const waveSize = Math.max(2, ((args && args.waveSize) || 6) | 0)
const projectKeys = Object.keys(projects)

if (!atoms.length) throw new Error('tz-coverage: пустой список атомов (args.atoms)')
if (!projectKeys.length) throw new Error('tz-coverage: не заданы проекты (args.projects)')

function chunk(list, size) {
  const out = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

function reposText(def) {
  return def.repos.map((r) => `- ${r.name}: ${r.path} — ${r.focus}`).join('\n')
}

function batchText(batch) {
  return batch.map((a) => `${a.id} | п.${a.punkt} | ${a.title}\n   Цитата из ТЗ: ${a.quote}`).join('\n')
}

const VERIFY_SCHEMA = {
  type: 'object',
  properties: {
    rows: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          status: { type: 'string', enum: ['Покрыто', 'Покрыто (вопрос)', 'Частично', 'Не покрыто', 'Критично'] },
          basis: { type: 'string' },
          evidence: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'status', 'basis', 'evidence'],
        additionalProperties: false,
      },
    },
  },
  required: ['rows'],
  additionalProperties: false,
}

const AUDIT_SCHEMA = {
  type: 'object',
  properties: {
    corrections: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          verdict: { type: 'string', enum: ['подтверждено', 'понизить'] },
          status: { type: 'string', enum: ['Покрыто', 'Покрыто (вопрос)', 'Частично', 'Не покрыто', 'Критично'] },
          basis: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['id', 'verdict'],
        additionalProperties: false,
      },
    },
  },
  required: ['corrections'],
  additionalProperties: false,
}

function verifyPrompt(batch, pdef) {
  return [
    'Ты — аналитик-верификатор покрытия требований АСУОП. Режим: ТОЛЬКО ЧТЕНИЕ. Ничего не создавай, не меняй, не удаляй — только grep/glob/read/pwsh-чтение.',
    '',
    `Проект: ${pdef.label}. Его репозитории:`,
    reposText(pdef),
    '',
    'Дан пакет функциональных требований из ТЗ (id | пункт | формулировка, цитата):',
    batchText(batch),
    '',
    'Для КАЖДОГО требования определи, покрыто ли оно реализацией в репозиториях проекта:',
    '1. Ищи по коду через grep/glob — по русским терминам и английским идентификаторам домена (перевозчик/carrier, маршрут/route, тариф/tariff/fare, терминал/terminal, стоп-лист/blocklist/stoplist, льгота/benefit/privilege, компенсация/compensation/settlement, отчёт/report, карта/card, транзакция/transaction, инкассация и т.п.). Проверяй модели данных и миграции БД, эндпоинты API/контроллеры, экраны фронтенда, docs/ADR.',
    '2. Проверяй фактическое поведение (создание/редактирование/удаление/поиск/история/расчёт...), а не только упоминание слова в коде.',
    '3. Статусы:',
    '   - "Покрыто" — функция реализована (модель + логика, или экран/API).',
    '   - "Покрыто (вопрос)" — реализовано, но есть открытый вопрос; вопрос укажи в basis.',
    '   - "Частично" — часть есть, части нет; в basis: что есть и чего нет.',
    '   - "Не покрыто" — не найдено после поиска по 2–3 семействам терминов; в basis: что именно искал.',
    '   - "Критично" — явный пробел в важной функции, которую нельзя заявить; в basis: суть пробела.',
    '4. basis — 1–2 фразы для аналитика, без вырезок кода, с указанием репозитория/модуля (напр.: «pro-domain: справочник маршрутов с редактированием есть; истории версий нет»).',
    '5. evidence — 1–4 конкретных артефакта (пути файлов относительно корня репозитория / имена модулей), либо «не найдено: искал X, Y».',
    '',
    'Верни результат строго по схеме: rows — ровно по одной строке на каждый id пакета, без пропусков и лишних id.',
  ].join('\n')
}

function auditPrompt(rows, pdef) {
  const rowsText = rows.map((r) => `${r.id} | ${r.title}\n   Статус: ${r.status} | Основание: ${r.basis}\n   Доказательства: ${(r.evidence || []).join('; ')}`).join('\n')
  return [
    'Ты — независимый аудитор качества сверки требований АСУОП. Режим: ТОЛЬКО ЧТЕНИЕ. Другой агент уже присвоил статусы; твоя работа — попытаться их опровергнуть.',
    '',
    `Проект: ${pdef.label}. Его репозитории:`,
    reposText(pdef),
    '',
    'Строки (id | требование, заявленный статус/основание/доказательства):',
    rowsText,
    '',
    'Для каждой строки:',
    '- «Покрыто» / «Покрыто (вопрос)» / «Частично» / «Критично»: открой указанные доказательства и проверь, что они действительно реализуют требование. Голословное основание, несуществующий файл или функция, не соответствующая требованию → verdict "понизить".',
    '- «Не покрыто»: выполни независимый поиск по репозиториям (2–3 альтернативных семейства терминов, включая английские идентификаторы). Нашёл реализацию → verdict "понизить".',
    '- Всё сходится → verdict "подтверждено" (status/basis можно не повторять).',
    '- Для "понизить" обязательно укажи новые status и basis и reason (что именно нашёл при проверке).',
    '',
    'Верни corrections строго по схеме — по одной записи на каждый id.',
  ].join('\n')
}

async function runOnce(prompt, opts) {
  const res = await agent(prompt, opts)
  if (res) return res
  log(`агент вернул null, повтор: ${opts.label}`)
  return await agent(prompt, opts)
}

// Волновой запуск: не более waveSize сабагентов одновременно — щадит лимиты оркестратора.
async function runWaves(jobs) {
  const out = []
  for (let i = 0; i < jobs.length; i += waveSize) {
    log(`волна ${(i / waveSize + 1) | 0}/${Math.ceil(jobs.length / waveSize)}: заданий ${Math.min(waveSize, jobs.length - i)}`)
    const part = await parallel(jobs.slice(i, i + waveSize))
    for (const r of part) out.push(r)
  }
  return out
}

phase('Сверка')
const chunks = chunk(atoms, chunkSize)
log(`атомов: ${atoms.length}; пачек: ${chunks.length}; проектов: ${projectKeys.length}; заданий сверки: ${chunks.length * projectKeys.length}`)

const verifyJobs = []
chunks.forEach((batch, bi) => {
  projectKeys.forEach((pk) => {
    verifyJobs.push(async () => {
      const res = await runOnce(verifyPrompt(batch, projects[pk]), { schema: VERIFY_SCHEMA, label: `verify:${pk}:c${bi + 1}`, phase: 'Сверка' })
      return res && { project: pk, rows: res.rows }
    })
  })
})
const verifyResults = (await runWaves(verifyJobs)).filter(Boolean)
const failedVerifyJobs = chunks.length * projectKeys.length - verifyResults.length

const byId = new Map()
for (const a of atoms) byId.set(a.id, { ...a, verdicts: {} })
function mergeRows(project, rows, onlyMissing) {
  for (const row of rows || []) {
    const rid = typeof row.id === 'string' ? row.id.trim() : row.id
    const slot = byId.get(rid)
    if (slot && (!onlyMissing || !slot.verdicts[project])) {
      slot.verdicts[project] = { status: row.status, basis: row.basis || '', evidence: row.evidence || [] }
    }
  }
}
for (const vr of verifyResults) mergeRows(vr.project, vr.rows, false)

// Добивка: верификатор иногда пропускает id — добираем пропущенные строки отдельными заданиями.
const missingByProject = new Map()
for (const pk of projectKeys) missingByProject.set(pk, [])
for (const a of byId.values()) {
  for (const pk of projectKeys) if (!a.verdicts[pk]) missingByProject.get(pk).push(a)
}
const missingTotal = [...missingByProject.values()].reduce((s, m) => s + m.length, 0)
let refilledJobs = 0
if (missingTotal > 0) {
  const refillJobs = []
  for (const [pk, missing] of missingByProject) {
    for (const batch of chunk(missing, chunkSize)) {
      if (!batch.length) continue
      refillJobs.push(async () => {
        const res = await runOnce(verifyPrompt(batch, projects[pk]), { schema: VERIFY_SCHEMA, label: `refill:${pk}:${batch[0].id}`, phase: 'Сверка' })
        return res && { project: pk, rows: res.rows }
      })
    }
  }
  refilledJobs = refillJobs.length
  log(`добивка пропущенных строк: ${missingTotal} атомов, заданий: ${refillJobs.length}`)
  const refillResults = (await runWaves(refillJobs)).filter(Boolean)
  for (const vr of refillResults) mergeRows(vr.project, vr.rows, true)
}
const stillMissing = [...byId.values()].filter((a) => !projectKeys.every((pk) => a.verdicts[pk])).map((a) => a.id)

phase('Адверсальная проверка')
const auditJobs = []
chunks.forEach((batch, bi) => {
  projectKeys.forEach((pk) => {
    const rows = batch
      .map((a) => byId.get(a.id))
      .filter((a) => a && a.verdicts && a.verdicts[pk])
      .map((a) => ({ id: a.id, title: a.title, ...a.verdicts[pk] }))
    if (!rows.length) return
    auditJobs.push(async () => {
      const res = await runOnce(auditPrompt(rows, projects[pk]), { schema: AUDIT_SCHEMA, label: `audit:${pk}:c${bi + 1}`, phase: 'Адверсальная проверка' })
      return res && { project: pk, corrections: res.corrections }
    })
  })
})
const auditResults = (await runWaves(auditJobs)).filter(Boolean)

const corrections = []
for (const ar of auditResults) {
  for (const c of ar.corrections || []) corrections.push({ project: ar.project, ...c })
}

return {
  stats: {
    atoms: atoms.length,
    chunks: chunks.length,
    projects: projectKeys,
    failedVerifyJobs,
    refilledJobs,
    stillMissing,
    verifiedAtoms: [...byId.values()].filter((a) => projectKeys.every((pk) => a.verdicts[pk])).length,
    corrections: corrections.filter((c) => c.verdict === 'понизить').length,
  },
  atoms: [...byId.values()],
  corrections,
}
