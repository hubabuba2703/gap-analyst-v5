/**
 * Client half of the GAP analyst plugin.
 *
 * The preset `gap-analyst-v5` (and the earlier `gap-analyst-v2`, kept for old
 * installs) compares the code of systems that the user names
 * and fills with repositories in one window. This half owns that window:
 *
 *  - a compact chip above the composer (session scope) that knows which preset
 *    the session runs and opens the window;
 *  - the window itself, mounted in `shell.overlay` — the frame-wide floating
 *    layer — so it is never clipped by the docked composer;
 *  - a small shared store, because both registrations live in one module while
 *    occupying different slots.
 *
 * Rules this half keeps:
 *  - nothing is shown outside a GAP preset session (`gap-analyst-v5` or the
 *    legacy `gap-analyst-v2`): the chip reads the session's recorded preset and
 *    renders null otherwise;
 *  - nothing opens by itself: the window waits for the chip, because a window
 *    that pops up over a fresh session hides the conversation the user wants;
 *  - the chip and the window ride the chat column, not the viewport: the chip
 *    shrinks to its own text and starts on the input card's left edge, and the
 *    window is a left-anchored sheet of that same column, never wider than it;
 *  - the window is dressed from the same tokens and control shapes as the
 *    «Настройка репозиториев СберТройки» page it borrows its data from;
 *  - the Host validates every save; the window only mirrors its refusals;
 *  - the window never edits repository cards — it reads the list the
 *    repository plugin publishes and stores only a selection.
 */
window.__ModuleLoader__.load({
  id: 'dsh-gap-analyst-v5',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const ROUTE = '/gap-analyst'
    const PRESET_IDS = ['gap-analyst-v5', 'gap-analyst-v2']
    const NAME_LIMIT = 120
    const MIN_SYSTEMS = 2
    const MAX_SYSTEMS = 8
    /** A leading LEFT-TO-RIGHT MARK keeps a path one LTR run, so the RTL
     * ellipsis clips its start instead of reordering its segments. */
    const LRM = '\u200E'

    const ORDINALS = ['первой', 'второй', 'третьей', 'четвёртой', 'пятой', 'шестой', 'седьмой', 'восьмой']
    /** «Имя первой системы» — the label the user asked for, by position. */
    function nameLabel(index) {
      return ORDINALS[index] === undefined ? `Имя системы ${index + 1}` : `Имя ${ORDINALS[index]} системы`
    }

    const STYLE = `
/* The dock row: the chip shrinks to its own text on the input card's left
   edge, and the manual switch rides the card's right edge. The composer
   variables come from the conversation shell, with plain fallbacks for the
   hero occurrence. */
.gapanalyst-dock {
  align-self: flex-start;
  box-sizing: border-box;
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  width: 100%;
  max-width: min(
    calc(100% - 2 * var(--dsh-composer-side-clearance, 16px)),
    var(--dsh-composer-card-max-width, 100%)
  );
  margin-inline-start: max(
    var(--dsh-composer-side-clearance, 16px),
    calc((100% - var(--dsh-composer-card-max-width, 100%)) / 2)
  );
}
.gapanalyst-chip {
  box-sizing: border-box;
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  min-width: 0;
  padding: 4px 8px 4px 10px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  font-size: 12.5px; line-height: 18px;
}
.gapanalyst-chip-title {
  flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-secondary);
}
.gapanalyst-chip-value { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
.gapanalyst-chip-value.is-empty { color: var(--dsw-alias-state-warn-primary); }
.gapanalyst-chip-value.is-error { color: var(--dsw-alias-state-error-primary); }
.gapanalyst-chip-error { flex: 1 1 100%; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 16px; }

/* The manual-mode switch: one control, mounted in the dock and in the window. */
.gapanalyst-toggle {
  display: inline-flex; flex: none; align-items: center; gap: 6px;
  padding: 2px 6px; border-radius: 8px;
  color: var(--dsw-alias-label-secondary);
  font-size: 12.5px; line-height: 18px; white-space: nowrap;
  cursor: pointer; user-select: none;
}
.gapanalyst-toggle:hover { color: var(--dsw-alias-label-primary); }
.gapanalyst-toggle.is-dock { margin-inline-start: auto; }
.gapanalyst-toggle.is-busy { opacity: 0.55; cursor: default; }
.gapanalyst-toggle:focus-within { outline: 2px solid #1f6feb; outline-offset: 1px; }
.gapanalyst-toggle-input { width: 14px; height: 14px; margin: 0; accent-color: #1f6feb; cursor: pointer; }
.gapanalyst-toggle-input:disabled { cursor: default; }

/* Window: a left-anchored sheet of the chat column. */
.gapanalyst-backdrop { position: fixed; inset: 0; z-index: 9000; background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.4)); }
.gapanalyst-dialog {
  position: absolute; top: 50%; transform: translateY(-50%);
  box-sizing: border-box; max-height: calc(100vh - 32px); overflow: auto;
  display: flex; flex-direction: column; gap: 10px;
  padding: 14px 16px 12px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  box-shadow: var(--dsw-elevation-panel, 0 24px 64px rgba(0, 0, 0, 0.35));
  font-size: 13px; line-height: 19px;
}
.gapanalyst-dialog:focus { outline: none; }
.gapanalyst-dialog *, .gapanalyst-dialog *::before, .gapanalyst-dialog *::after { box-sizing: border-box; }
.gapanalyst-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.gapanalyst-head-actions { display: flex; flex: none; align-items: center; gap: 8px; }
.gapanalyst-manual-hint { color: var(--dsw-alias-state-warn-primary); }
.gapanalyst-title { margin: 0; font-size: 14px; font-weight: 600; line-height: 22px; }
.gapanalyst-grid {
  display: grid; gap: 10px; align-items: start;
  grid-template-columns: repeat(auto-fit, minmax(232px, 1fr));
}
.gapanalyst-card {
  display: flex; flex-direction: column; min-width: 0;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2);
  /* A block scrolled into view must clear the pinned message above the grid. */
  scroll-margin-top: 44px;
}
.gapanalyst-card-head { display: flex; align-items: center; gap: 4px; padding: 6px 10px; min-height: 44px; }
.gapanalyst-card-toggle {
  display: flex; flex: 1 1 auto; align-items: center; gap: 8px; min-width: 0;
  padding: 3px 0; border: 0; background: none; color: inherit; font: inherit;
  text-align: left; cursor: pointer; border-radius: 6px;
}
.gapanalyst-card-toggle:hover .gapanalyst-card-name { color: var(--dsw-alias-brand-primary); }
.gapanalyst-card-name {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary);
}
.gapanalyst-card-body { display: flex; flex-direction: column; gap: 8px; padding: 0 10px 10px; }
.gapanalyst-chevron { display: inline-flex; flex: none; color: var(--dsw-alias-label-secondary); transition: transform 120ms ease; }
.gapanalyst-chevron.is-open { transform: rotate(90deg); }
.gapanalyst-label { display: block; font-size: 12px; font-weight: 550; color: var(--dsw-alias-label-secondary); }
.gapanalyst-input, .gapanalyst-select {
  width: 100%; min-width: 0; height: 32px; padding: 0 9px; border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px;
}
.gapanalyst-input::placeholder { color: var(--dsw-alias-label-tertiary); }
.gapanalyst-input:focus, .gapanalyst-select:focus { outline: 2px solid #1f6feb; outline-offset: 1px; }
.gapanalyst-input[aria-invalid='true'] { border-color: var(--dsw-alias-state-error-primary); }
.gapanalyst-repos { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.gapanalyst-repo-item { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.gapanalyst-repo {
  display: flex; align-items: center; gap: 6px; min-width: 0;
  padding: 4px 4px 4px 8px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  background: var(--dsw-alias-bg-base);
}
.gapanalyst-repo-main { display: flex; flex: 1 1 auto; flex-direction: column; gap: 1px; min-width: 0; }
.gapanalyst-repo-lead { display: flex; align-items: center; gap: 6px; min-width: 0; }
.gapanalyst-repo-name {
  flex: 0 1 auto;
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 12.5px; font-weight: 600;
}
/* The path keeps its tail: overflow is clipped at the line START, so «…\\team\\repo»
   shows where the repository lives instead of its protocol. */
.gapanalyst-repo-path {
  min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  direction: rtl; text-align: left;
  font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
  font-size: 11px; color: var(--dsw-alias-label-secondary);
}
.gapanalyst-repo-path.is-missing { direction: ltr; color: var(--dsw-alias-state-error-primary); }
.gapanalyst-pill {
  flex: none; padding: 1px 6px; border-radius: 999px; white-space: nowrap;
  border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary);
  font-size: 10px; line-height: 14px;
}
.gapanalyst-addrow { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.gapanalyst-addrow .gapanalyst-select { flex: 1 1 132px; }
.gapanalyst-btn {
  display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary);
  cursor: pointer; font: inherit; font-size: 12.5px; white-space: nowrap;
}
.gapanalyst-btn:hover { border-color: var(--dsw-alias-brand-primary); }
.gapanalyst-btn:disabled { opacity: 0.55; cursor: default; }
.gapanalyst-btn-primary { background: #1f6feb; border-color: #1f6feb; color: #fff; font-weight: 600; }
.gapanalyst-btn-primary:hover { background: #1a5fd0; border-color: #1a5fd0; }
.gapanalyst-btn-danger { border-color: transparent; background: transparent; color: var(--dsw-alias-state-error-primary); }
.gapanalyst-btn-danger:hover { border-color: var(--dsw-alias-state-error-primary); }
.gapanalyst-iconbtn {
  display: inline-flex; flex: none; align-items: center; justify-content: center;
  width: 32px; height: 32px; padding: 0; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-secondary);
}
.gapanalyst-iconbtn:hover { border-color: #1f6feb; color: var(--dsw-alias-label-primary); }
.gapanalyst-iconbtn:disabled { opacity: 0.55; cursor: default; }
.gapanalyst-iconbtn-danger:hover { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.gapanalyst-btn:focus-visible, .gapanalyst-iconbtn:focus-visible,
.gapanalyst-card-toggle:focus-visible, .gapanalyst-input:focus-visible, .gapanalyst-select:focus-visible {
  outline: 2px solid #1f6feb; outline-offset: 1px;
}
.gapanalyst-empty { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12.5px; line-height: 18px; }
.gapanalyst-error {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 8px;
  padding: 8px 10px; color: var(--dsw-alias-state-error-primary); font-size: 12.5px;
}
.gapanalyst-error.is-pinned {
  position: sticky; top: 0; z-index: 1;
  background: var(--dsw-alias-bg-layer-1);
}
.gapanalyst-error-text { flex: 1 1 160px; min-width: 0; }
.gapanalyst-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 2px; }
.gapanalyst-foot-spacer { flex: 1 1 auto; }
`

    /** The shared snapshot both registrations read. */
    const state = {
      sessionId: null,
      generation: 0,
      loading: false,
      loaded: false,
      cards: [],
      config: null,
      manual: false,
      manualSaving: false,
      lastUsed: null,
      open: false,
      draft: null,
      error: '',
      errorIndex: -1,
      errorAt: 0,
      saving: false,
    }

    const listeners = new Set()
    /** The control that had focus when the window opened, to give it back. */
    let focusReturn = null
    /** Client-only identity for a system block: fold state and pending choices
     * ride it instead of the block's position, so removing a block cannot move
     * another block's state onto it. */
    let systemSeq = 0

    function emit() {
      for (const listener of [...listeners]) {
        try {
          listener()
        } catch (error) {
          // A broken subscriber must not break the other one.
          console.error(error)
        }
      }
    }

    function patch(next) {
      Object.assign(state, next)
      emit()
    }

    function useStore() {
      const [, force] = React.useState(0)
      React.useEffect(() => {
        const listener = () => force((value) => value + 1)
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      }, [])
      return state
    }

    async function call(method, args) {
      try {
        const response = await fetch(ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ method, args: args || {} }),
          credentials: 'same-origin',
        })
        const text = await response.text()
        if (text === '') {
          return { ok: false, error: { message: `Маршрут GAP-аналитика ответил HTTP ${response.status} без тела. Перезагрузите страницу.` } }
        }
        try {
          return JSON.parse(text)
        } catch {
          return { ok: false, error: { message: `Маршрут GAP-аналитика ответил не JSON (HTTP ${response.status}).` } }
        }
      } catch (error) {
        return { ok: false, error: { message: String(error && error.message ? error.message : error) } }
      }
    }

    function newSystem(name) {
      systemSeq += 1
      return { key: `s${systemSeq}`, name: name === undefined ? '' : String(name), repos: [] }
    }

    /** The stored systems, carrying a fresh client-only key each. */
    function cloneSystems(systems) {
      return (Array.isArray(systems) ? systems : []).map((system) => ({
        ...newSystem(system && system.name ? system.name : ''),
        repos: (Array.isArray(system && system.repos) ? system.repos : []).map((repo) => ({
          name: String(repo && repo.name ? repo.name : ''),
          focus: String(repo && repo.focus ? repo.focus : ''),
        })),
      }))
    }

    /**
     * Prefill the window: the session's saved systems, else the last used ones,
     * else the two empty blocks a comparison starts from.
     */
    function draftFrom(systems) {
      const source = cloneSystems(systems)
      while (source.length < MIN_SYSTEMS) source.push(newSystem())
      const trimmed = source.slice(0, MAX_SYSTEMS)
      // Above two systems only the first block opens: names and repository
      // counts stay readable while the window keeps its height.
      const expanded = {}
      for (const system of trimmed) expanded[system.key] = trimmed.length <= 2 || system === trimmed[0]
      return { systems: trimmed, expanded, choices: {}, baseline: signature(trimmed) }
    }

    /** What a save would post, as one comparable string: the dirty check. */
    function signature(systems) {
      return JSON.stringify((Array.isArray(systems) ? systems : []).map((system) => ({
        name: String(system && system.name ? system.name : '').trim(),
        repos: (Array.isArray(system && system.repos) ? system.repos : []).map((repo) => ({
          name: String(repo && repo.name ? repo.name : '').trim(),
          focus: String(repo && repo.focus ? repo.focus : '').trim(),
        })),
      })))
    }

    function cardByName(cards, name) {
      return cards.find((card) => card.name === name)
    }

    /**
     * The address a card shows. A Host that predates the `path` field sends the
     * composed line instead (`Git <url> · ветка <branch>`), so the source word
     * and the branch caption are stripped: the window prints the bare address.
     */
    function cardAddress(card) {
      if (card === undefined) return ''
      if (card.path) return card.path
      return String(card.detail ? card.detail : '')
        .replace(/^Git\s+/, '')
        .replace(/^Локальная папка\s+/, '')
        .replace(/\s*·\s*ветка\s+/g, ' · ')
    }

    function availableCards(cards, system) {
      const used = new Set((system.repos || []).map((repo) => repo.name))
      return cards.filter((card) => card.enabled && !used.has(card.name))
    }

    /** @returns the first problem and the block that owns it (to open it). */
    function validateDraft(systems) {
      if (systems.length < MIN_SYSTEMS) return { message: `Нужно не меньше ${MIN_SYSTEMS} систем.`, key: '' }
      if (systems.length > MAX_SYSTEMS) return { message: `Не больше ${MAX_SYSTEMS} систем.`, key: '' }
      const names = new Set()
      for (let index = 0; index < systems.length; index += 1) {
        const system = systems[index]
        const name = system.name.trim()
        if (name === '') return { message: `Задайте ${nameLabel(index).toLowerCase()}.`, key: system.key }
        if (name.length > NAME_LIMIT) return { message: `${nameLabel(index)} длиннее ${NAME_LIMIT} символов.`, key: system.key }
        if (names.has(name.toLowerCase())) return { message: 'Имена систем должны различаться.', key: system.key }
        names.add(name.toLowerCase())
        if (system.repos.length === 0) return { message: `Добавьте репозиторий в систему «${name}».`, key: system.key }
      }
      return { message: '', key: '' }
    }

    async function load(sessionId) {
      const generation = state.generation + 1
      patch({ generation, sessionId, loading: true, error: '', errorIndex: -1, manualSaving: false })
      const response = await call('state', { sessionId })
      if (state.generation !== generation) return
      if (!response.ok) {
        // Drop the previous answer with the failure: a stale card list or a
        // stale system list must never be mistaken for this session's.
        patch({
          loading: false,
          loaded: false,
          cards: [],
          config: null,
          manual: false,
          lastUsed: null,
          error: (response.error && response.error.message) || 'Не удалось прочитать настройки GAP-анализа.',
        })
        return
      }
      const value = response.value || {}
      patch({
        loading: false,
        loaded: true,
        cards: Array.isArray(value.cards) ? value.cards : [],
        config: Array.isArray(value.config) ? value.config : null,
        manual: value.manual === true,
        lastUsed: Array.isArray(value.lastUsed) ? value.lastUsed : null,
      })
    }

    async function openDialog() {
      // The card list belongs to the repository settings page, which may have
      // added or removed a repository since the last read. Ask the Host on every
      // opening: a cached list would hide a repository added after the first open
      // until the page is reloaded.
      if (state.sessionId !== null && !state.loading) await load(state.sessionId)
      // A failed read keeps its message: it is what the window has to show.
      const failed = !state.loaded && state.error !== ''
      patch({
        open: true,
        error: failed ? state.error : '',
        errorIndex: -1,
        draft: draftFrom(state.config || state.lastUsed),
      })
    }

    /** Retry a failed read from inside the window and prefill it when it lands. */
    async function reloadFromWindow() {
      if (state.sessionId === null) return
      await load(state.sessionId)
      if (!state.loaded) return
      patch({ error: '', errorIndex: -1, draft: draftFrom(state.config || state.lastUsed) })
    }

    function closeDialog() {
      patch({ open: false, draft: null, error: '', errorIndex: -1 })
    }

    async function saveDialog() {
      const draft = state.draft
      if (draft === null) return
      // Validation reads the draft rows (they carry the block key); the Host
      // receives only the two documented fields.
      const problem = validateDraft(draft.systems)
      if (problem.message !== '') {
        // Open the block the message is about, so the field it names is visible.
        const index = draft.systems.findIndex((system) => system.key === problem.key)
        const expanded = problem.key === '' ? draft.expanded : { ...draft.expanded, [problem.key]: true }
        patch({
          error: problem.message,
          errorIndex: index,
          errorAt: state.errorAt + 1,
          draft: { ...draft, expanded },
        })
        return
      }
      const systems = draft.systems.map((system) => ({
        name: system.name.trim(),
        repos: system.repos.map((repo) => ({ name: repo.name, focus: repo.focus.trim() })),
      }))
      patch({ saving: true, error: '', errorIndex: -1 })
      const response = await call('save', { sessionId: state.sessionId, systems })
      if (!response.ok) {
        patch({ saving: false, error: (response.error && response.error.message) || 'Не удалось сохранить системы.' })
        return
      }
      const saved = response.value && Array.isArray(response.value.systems) ? response.value.systems : systems
      patch({ saving: false, open: false, draft: null, config: saved, lastUsed: saved })
    }

    async function clearConfig() {
      if (state.sessionId === null) return
      patch({ saving: true, error: '', errorIndex: -1 })
      const response = await call('clear', { sessionId: state.sessionId })
      if (!response.ok) {
        patch({ saving: false, error: (response.error && response.error.message) || 'Не удалось убрать настройку.' })
        return
      }
      // The Host keeps `lastUsed` globally; the page forgets it here so that a
      // window opened right after a clear starts from empty blocks instead of
      // the systems the user just removed.
      patch({ saving: false, config: null, lastUsed: null, open: false, draft: null })
    }

    /**
     * Switch manual mode. The Host owns the value, so the control follows the
     * answer and a failure puts the previous state back with a message.
     */
    async function setManual(value) {
      if (state.sessionId === null || !state.loaded || state.manualSaving) return
      const generation = state.generation
      const previous = state.manual
      const wanted = value === true
      patch({ manual: wanted, manualSaving: true, error: '', errorIndex: -1 })
      const response = await call('mode', { sessionId: state.sessionId, manual: wanted })
      // Another session took over while the switch was in flight: its state wins.
      if (state.generation !== generation) return
      if (!response.ok) {
        patch({
          manual: previous,
          manualSaving: false,
          error: (response.error && response.error.message) || 'Не удалось переключить ручной режим.',
        })
        return
      }
      const saved = response.value && typeof response.value.manual === 'boolean' ? response.value.manual : wanted
      patch({ manual: saved, manualSaving: false })
    }

    /**
     * The chat column's own geometry, read from the input card the conversation
     * shell publishes (`data-composer-card`) and, failing that, from its seat and
     * the composer variables: the window is a sheet of that column, so it starts
     * on the card's left edge and never outgrows the card. A page without those
     * marks (an embedded view, an older shell) gets a centred fallback instead of
     * a broken position.
     */
    function measureChatColumn() {
      const viewport = window.innerWidth
      const clamp = (left, width) => {
        const boundedLeft = Math.max(16, Math.min(left, Math.max(16, viewport - 48)))
        const room = Math.max(0, viewport - boundedLeft - 16)
        const boundedWidth = Math.max(Math.min(280, room), Math.min(width, room))
        return { left: Math.round(boundedLeft), width: Math.round(boundedWidth) }
      }
      const card = document.querySelector('[data-composer-card]')
      if (card !== null && card !== undefined) {
        const rect = card.getBoundingClientRect()
        if (rect.width > 0) return clamp(rect.left, rect.width)
      }
      const seat = document.querySelector('[data-composer-seat]')
      const host = seat !== null && seat !== undefined
        ? seat
        : document.querySelector('[data-conversation-region="chat"]')
      if (host === null || host === undefined) return clamp(24, viewport - 48)
      const rect = host.getBoundingClientRect()
      if (!(rect.width > 0)) return clamp(24, viewport - 48)
      const style = window.getComputedStyle(host)
      const clearance = Number.parseFloat(style.getPropertyValue('--dsh-composer-side-clearance')) || 16
      const cardMax = resolveLength(host, '--dsh-composer-card-max-width')
      const width = cardMax > 0 ? Math.min(rect.width - 2 * clearance, cardMax) : rect.width - 2 * clearance
      const left = rect.left + (cardMax > 0 ? Math.max(clearance, (rect.width - cardMax) / 2) : clearance)
      return clamp(left, width)
    }

    /**
     * Resolve one composer variable to pixels. A custom property comes back as
     * its unresolved token, so the measurement runs through a throwaway child
     * whose width the browser resolves like any other declaration. The probe
     * rides the same seat the variable is declared above, so a percentage in it
     * resolves against the box that would apply it.
     */
    function resolveLength(host, name) {
      const probe = document.createElement('div')
      probe.style.position = 'absolute'
      probe.style.visibility = 'hidden'
      probe.style.pointerEvents = 'none'
      probe.style.height = '0'
      probe.style.width = `var(${name})`
      host.appendChild(probe)
      const value = probe.getBoundingClientRect().width
      host.removeChild(probe)
      return Number.isFinite(value) ? value : 0
    }

    /** One inline stroke icon; the page ships no icon package. */
    function IconGlyph(props) {
      const box = {
        width: 16,
        height: 16,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: false,
      }
      if (props.name === 'chevron') return h('svg', box, h('path', { d: 'M6 3.4 10.7 8 6 12.6' }))
      if (props.name === 'plus') return h('svg', box, h('path', { d: 'M8 3.2v9.6' }), h('path', { d: 'M3.2 8h9.6' }))
      if (props.name === 'close') return h('svg', box, h('path', { d: 'M3.6 3.6l8.8 8.8' }), h('path', { d: 'M12.4 3.6l-8.8 8.8' }))
      if (props.name === 'trash')
        return h(
          'svg',
          box,
          h('path', { d: 'M2.6 4.4h10.8' }),
          h('path', { d: 'M6 4.4V2.9h4v1.5' }),
          h('path', { d: 'M4.6 4.4l.6 8.4h5.6l.6-8.4' }),
          h('path', { d: 'M6.7 6.9v3.6' }),
          h('path', { d: 'M9.3 6.9v3.6' }),
        )
      return null
    }

    /** An icon-only action; its name lives in the tooltip and the label. */
    function IconButton(props) {
      return h(
        'button',
        {
          type: 'button',
          className: `gapanalyst-iconbtn${props.danger === true ? ' gapanalyst-iconbtn-danger' : ''}`,
          title: props.label,
          'aria-label': props.label,
          disabled: props.disabled === true,
          onClick: props.onClick,
        },
        h(IconGlyph, { name: props.icon }),
      )
    }

    /**
     * The manual-mode switch. The dock and the window mount the same component
     * over one shared store, so both controls always show the same state.
     */
    function ManualToggle(props) {
      const busy = props.busy === true
      const disabled = busy || props.disabled === true
      return h(
        'label',
        {
          className: `gapanalyst-toggle${props.dock === true ? ' is-dock' : ''}${busy ? ' is-busy' : ''}`,
          title: 'Ручной ввод: системы и пути задаёт человек в чате, настройки окна не используются',
          'data-gap-analyst-manual': props.dock === true ? 'dock' : 'dialog',
        },
        h('input', {
          className: 'gapanalyst-toggle-input',
          type: 'checkbox',
          checked: props.checked === true,
          disabled,
          onChange: (event) => props.onChange(event.target.checked),
        }),
        h('span', null, 'Ручной ввод'),
      )
    }

    /**
     * Bind one slot component to the session's preset.
     *
     * Several slots may host this plugin for the same session, so the store
     * keeps the loaded systems and a second mount reuses them instead of
     * refetching; only the open window is closed on unmount.
     */
    function useGapSession(props) {
      const sessionId = props.sessionId
      const preset = props.useSessions((session) => {
        const row = session.byId[sessionId]
        const value = row && row.projectionValues ? row.projectionValues.agentPreset : undefined
        return typeof value === 'string' ? value : undefined
      })
      const ours = typeof preset === 'string' && PRESET_IDS.includes(preset)
      React.useEffect(() => {
        if (ours && state.sessionId !== sessionId) void load(sessionId)
        return () => {
          if (state.open && state.sessionId === sessionId) patch({ open: false, draft: null })
        }
      }, [ours, sessionId])
      return { sessionId, ours }
    }

    /** The chip above the composer: it owns the session and preset check. */
    function GapChip(props) {
      const store = useStore()
      const { sessionId, ours } = useGapSession(props)
      if (!ours) return null
      const current = store.sessionId === sessionId ? store.config : null
      const failed = store.sessionId === sessionId && !store.loaded && store.error !== ''
      const ready = store.sessionId === sessionId && store.loaded
      const busy = store.loading && !store.loaded
      const names = current === null ? [] : current.map((system) => system.name)
      const text = names.length === 0 ? 'не заданы' : names.join(' ↔ ')
      const shown = failed ? 'не удалось прочитать' : busy ? 'загрузка…' : text
      const valueClass = failed
        ? 'gapanalyst-chip-value is-error'
        : current === null && !busy ? 'gapanalyst-chip-value is-empty' : 'gapanalyst-chip-value'
      // A failed switch belongs to the dock while the window is closed; with
      // the window open its own alert shows the message.
      const switchError = ready && !store.open && store.error !== ''
      return h(
        'div',
        { className: 'gapanalyst-dock' },
        h('style', null, STYLE),
        h(
          'div',
          { className: 'gapanalyst-chip' },
          h('span', { className: 'gapanalyst-chip-title' }, 'Системы для GAP-анализа:'),
          h('span', { className: valueClass, title: shown }, shown),
          h(
            'button',
            { type: 'button', className: 'gapanalyst-btn', onClick: () => void openDialog(), disabled: busy },
            failed ? 'Повторить' : current === null ? 'Задать' : 'Изменить',
          ),
        ),
        h(ManualToggle, {
          dock: true,
          checked: ready && store.manual === true,
          disabled: !ready || busy,
          busy: store.manualSaving === true,
          onChange: (value) => void setManual(value),
        }),
        switchError ? h('span', { className: 'gapanalyst-chip-error', role: 'alert' }, store.error) : null,
      )
    }

    /** One system block: its name, its repositories, and its own fold. */
    function SystemCard(props) {
      const {
        index, system, cards, expanded, choice, invalid, disabled, removable,
        onToggle, onName, onChoice, onAdd, onRemoveRepo, onRemoveSystem,
      } = props
      const options = availableCards(cards, system)
      // The block is named by its position and the name the user gave it; a
      // repository count says nothing about which system this is.
      const given = system.name.trim()
      const title = given === '' ? `Система ${index + 1}` : `Система ${index + 1}: ${given}`
      const header = h(
        'div',
        { className: 'gapanalyst-card-head' },
        h(
          'button',
          {
            type: 'button',
            className: 'gapanalyst-card-toggle',
            onClick: onToggle,
            'aria-expanded': expanded === true,
            'aria-controls': expanded === true ? `gapanalyst-body-${system.key}` : undefined,
            title: expanded === true ? 'Свернуть систему' : 'Развернуть систему',
          },
          h('span', { className: expanded === true ? 'gapanalyst-chevron is-open' : 'gapanalyst-chevron' }, h(IconGlyph, { name: 'chevron' })),
          h('span', { className: 'gapanalyst-card-name' }, title),
        ),
        removable === true
          ? h(IconButton, { icon: 'trash', label: `Удалить систему ${index + 1}`, danger: true, disabled, onClick: onRemoveSystem })
          : null,
      )
      if (expanded !== true) {
        return h('section', { className: 'gapanalyst-card', 'data-gap-system': index }, header)
      }
      return h(
        'section',
        { className: 'gapanalyst-card', 'data-gap-system': index },
        header,
        h(
          'div',
          { className: 'gapanalyst-card-body', id: `gapanalyst-body-${system.key}` },
          h('label', { className: 'gapanalyst-label', htmlFor: `gapanalyst-name-${system.key}` }, nameLabel(index)),
          h('input', {
            id: `gapanalyst-name-${system.key}`,
            className: 'gapanalyst-input',
            type: 'text',
            value: system.name,
            placeholder: index === 0 ? 'Например: ТКП-3' : index === 1 ? 'Например: ТКП-2' : 'Например: АБС',
            maxLength: NAME_LIMIT,
            disabled,
            'aria-invalid': invalid === true,
            onChange: (event) => onName(index, event.target.value),
          }),
          system.repos.length === 0
            ? h('p', { className: 'gapanalyst-empty' }, 'Репозитории не выбраны.')
            : [
                h('p', { className: 'gapanalyst-label gapanalyst-repos-label', key: 'repos-label' }, 'Репозитории:'),
                h(
                  'ul',
                  { className: 'gapanalyst-repos', key: 'repos' },
                  ...system.repos.map((repo, repoIndex) => {
                    const card = cardByName(cards, repo.name)
                    const key = `${system.key}:${repo.name}`
                    const path = card === undefined ? 'Карточка удалена из настроек' : cardAddress(card)
                    const pill = card === undefined
                      ? ''
                      : card.source === 'git'
                        ? card.branch ? `Git · ${card.branch}` : 'Git'
                        : card.source === 'local' ? 'папка' : 'нет источника'
                    return h(
                      'li',
                      { className: 'gapanalyst-repo-item', key },
                      h(
                        'div',
                        { className: 'gapanalyst-repo' },
                        h(
                          'div',
                          { className: 'gapanalyst-repo-main' },
                          // The source badge rides the name: the line below is the
                          // address alone, so it can lose its start without losing
                          // the repository's own identity.
                          h(
                            'div',
                            { className: 'gapanalyst-repo-lead' },
                            h('span', { className: 'gapanalyst-repo-name', title: repo.name }, repo.name),
                            pill === '' ? null : h('span', { className: 'gapanalyst-pill', title: path }, pill),
                          ),
                          card === undefined
                            ? h('span', { className: 'gapanalyst-repo-path is-missing' }, path)
                            : h('span', { className: 'gapanalyst-repo-path', title: path }, `${LRM}${path}`),
                        ),
                        h(IconButton, {
                          icon: 'trash',
                          label: `Убрать репозиторий ${repo.name}`,
                          danger: true,
                          disabled,
                          onClick: () => onRemoveRepo(index, repoIndex),
                        }),
                      ),
                    )
                  }),
                ),
              ],
          // Always offered: an empty list is a plain empty list, not a reason to
          // take the control away.
          h(
            'div',
            { className: 'gapanalyst-addrow' },
            h(
              'select',
              {
                className: 'gapanalyst-select',
                value: choice === undefined ? '' : choice,
                disabled,
                'aria-label': 'Репозиторий для добавления',
                onChange: (event) => onChoice(index, event.target.value),
              },
              h('option', { value: '' }, 'Добавить репозиторий…'),
              ...options.map((option) => h(
                'option',
                { key: option.name, value: option.name, title: cardAddress(option) },
                `${option.name} — ${option.source === 'git' ? (option.branch ? `Git · ${option.branch}` : 'Git') : 'папка'}`,
              )),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'gapanalyst-btn',
                disabled: disabled || choice === undefined || choice === '',
                onClick: () => onAdd(index),
              },
              'Добавить',
            ),
          ),
        ),
      )
    }

    /** The floating window mounted in the frame-wide overlay layer. */
    function GapDialog() {
      const store = useStore()
      const [anchor, setAnchor] = React.useState(() => ({ left: 24, width: 640 }))
      const sheet = React.useRef(null)

      // Measured before the first paint, so the sheet never shows up at the
      // viewport edge and then jumps onto the chat column. The card itself is
      // observed: the column also changes without a window resize (sidebar,
      // width handle), and the sheet must follow it.
      React.useLayoutEffect(() => {
        if (!store.open) return undefined
        const update = () => setAnchor(measureChatColumn())
        let observed = null
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { update(); watch() }) : null
        const watch = () => {
          if (observer === null) return
          const card = document.querySelector('[data-composer-card]')
          const seat = card === null || card === undefined ? document.querySelector('[data-composer-seat]') : card
          if (seat === null || seat === undefined || seat === observed) return
          if (observed !== null) observer.unobserve(observed)
          observed = seat
          observer.observe(seat)
        }
        update()
        watch()
        window.addEventListener('resize', update)
        return () => {
          window.removeEventListener('resize', update)
          if (observer !== null) observer.disconnect()
        }
      }, [store.open])

      // Focus belongs to the window while it is up, and goes back to the chip
      // afterwards: the composer behind the scrim must not swallow keystrokes.
      React.useLayoutEffect(() => {
        if (!store.open) return undefined
        focusReturn = document.activeElement instanceof HTMLElement ? document.activeElement : null
        if (sheet.current !== null) sheet.current.focus()
        return () => {
          if (focusReturn !== null && focusReturn.isConnected) focusReturn.focus()
          focusReturn = null
        }
      }, [store.open])

      React.useEffect(() => {
        if (!store.open) return undefined
        const onKey = (event) => {
          if (event.key === 'Escape' && state.saving !== true) closeDialog()
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [store.open])

      // A validation message opens the block it is about; bring that block into
      // view, because the message itself sits next to the buttons at the bottom.
      React.useEffect(() => {
        if (!store.open || store.errorIndex < 0) return
        const element = document.querySelector(`[data-gap-system="${store.errorIndex}"]`)
        if (element !== null && typeof element.scrollIntoView === 'function') element.scrollIntoView({ block: 'nearest' })
      }, [store.errorAt, store.open, store.errorIndex])

      if (!store.open || store.draft === null) return null
      const draft = store.draft
      const busy = store.saving
      const reading = store.loading && !store.loaded
      const loadFailed = !store.loaded && !reading && store.error !== ''
      // A card with no enabled source is not part of any run, so a window with
      // no usable card is as empty as a window with no cards at all.
      const noCards = store.cards.every((card) => card.enabled !== true)

      const update = (next) => patch({ draft: { ...draft, ...next }, error: '', errorIndex: -1 })
      const writeSystem = (system, change) => {
        update({ systems: draft.systems.map((row) => (row.key === system.key ? { ...row, ...change } : row)) })
      }
      const updateName = (index, value) => {
        const system = draft.systems[index]
        if (system !== undefined) writeSystem(system, { name: value })
      }
      const setChoice = (index, value) => {
        const system = draft.systems[index]
        if (system !== undefined) update({ choices: { ...draft.choices, [system.key]: value } })
      }
      const addRepo = (index) => {
        const system = draft.systems[index]
        if (system === undefined) return
        const name = draft.choices[system.key]
        if (name === undefined || name === '') return
        const card = cardByName(store.cards, name)
        if (card === undefined) return
        update({
          systems: draft.systems.map((row) => (row.key === system.key
            ? { ...row, repos: [...row.repos, { name, focus: '' }] }
            : row)),
          choices: { ...draft.choices, [system.key]: '' },
        })
      }
      const removeRepo = (index, repoIndex) => {
        const system = draft.systems[index]
        if (system === undefined) return
        update({
          systems: draft.systems.map((row) => (row.key === system.key
            ? { ...row, repos: row.repos.filter((_repo, where) => where !== repoIndex) }
            : row)),
        })
      }
      const addSystem = () => {
        if (draft.systems.length >= MAX_SYSTEMS) return
        const system = newSystem()
        // Only the new block opens: the rest fold to a header row each.
        const expanded = {}
        for (const row of draft.systems) expanded[row.key] = false
        expanded[system.key] = true
        update({ systems: [...draft.systems, system], expanded })
      }
      const removeSystem = (index) => {
        if (draft.systems.length <= MIN_SYSTEMS) return
        const removed = draft.systems[index]
        if (removed === undefined) return
        const systems = draft.systems.filter((_system, position) => position !== index)
        const expanded = { ...draft.expanded }
        delete expanded[removed.key]
        // Two blocks fit side by side, so they all open again; above that the
        // survivors keep the fold state they had.
        if (systems.length <= MIN_SYSTEMS) for (const system of systems) expanded[system.key] = true
        const choices = { ...draft.choices }
        delete choices[removed.key]
        update({ systems, expanded, choices })
      }
      const toggleSystem = (index) => {
        const system = draft.systems[index]
        if (system === undefined) return
        update({ expanded: { ...draft.expanded, [system.key]: draft.expanded[system.key] !== true } })
      }
      // Keep Tab inside the window: it is an aria-modal dialog over a live page.
      // The container itself takes focus on open, so "not on a control" is also
      // a wrap case — otherwise Shift+Tab from it walks into the page behind.
      const trapFocus = (event) => {
        if (event.key !== 'Tab' || sheet.current === null) return
        const focusable = [...sheet.current.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])')]
          .filter((element) => element.disabled !== true && element.offsetParent !== null)
        if (focusable.length === 0) {
          event.preventDefault()
          return
        }
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement
        const onControl = active !== null && active !== sheet.current && sheet.current.contains(active)
        if (!onControl) {
          event.preventDefault()
          ;(event.shiftKey === true ? last : first).focus()
          return
        }
        if (event.shiftKey === true && active === first) {
          event.preventDefault()
          last.focus()
        } else if (event.shiftKey !== true && active === last) {
          event.preventDefault()
          first.focus()
        }
      }
      const dirty = signature(draft.systems) !== draft.baseline

      return h(
        'div',
        {
          className: 'gapanalyst-backdrop',
          // A click on the scrim is the accidental close: it is refused while a
          // save runs and while the form holds unsaved edits. Escape, «Отмена»
          // and the cross stay deliberate ways out.
          onClick: (event) => {
            if (event.target === event.currentTarget && !busy && !dirty) closeDialog()
          },
        },
        h(
          'div',
          {
            className: 'gapanalyst-dialog',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': 'Системы для GAP-анализа',
            tabIndex: -1,
            ref: sheet,
            style: { left: anchor.left, width: anchor.width },
            onKeyDown: trapFocus,
          },
          h('style', null, STYLE),
          h(
            'div',
            { className: 'gapanalyst-head' },
            h('h2', { className: 'gapanalyst-title' }, 'Системы для GAP-анализа'),
            h(
              'div',
              { className: 'gapanalyst-head-actions' },
              h(ManualToggle, {
                checked: store.manual === true,
                disabled: busy || reading || loadFailed,
                busy: store.manualSaving === true,
                onChange: (value) => void setManual(value),
              }),
              h(IconButton, { icon: 'close', label: 'Закрыть окно', disabled: busy, onClick: closeDialog }),
            ),
          ),
          // The window stays usable in manual mode, but its choice is no longer
          // what the run reads: say so where the person is about to pick.
          store.manual === true
            ? h(
                'p',
                { className: 'gapanalyst-empty gapanalyst-manual-hint' },
                'Включён ручной ввод: выбор систем в этом окне не будет использован — системы и пути человек задаёт в чате.',
              )
            : null,
          // Pinned under the title: the block a message talks about is what
          // scrolls, so the reason must not scroll away with it.
          loadFailed || store.error === ''
            ? null
            : h('div', { className: 'gapanalyst-error is-pinned', role: 'alert' }, h('span', { className: 'gapanalyst-error-text' }, store.error)),
          loadFailed
            ? h(
                'div',
                { className: 'gapanalyst-error', role: 'alert' },
                h('span', { className: 'gapanalyst-error-text' }, store.error),
                h(
                  'button',
                  { type: 'button', className: 'gapanalyst-btn', onClick: () => void reloadFromWindow() },
                  'Повторить чтение',
                ),
              )
            : reading
              ? h('p', { className: 'gapanalyst-empty' }, 'Читаю настройки репозиториев…')
              : noCards
                ? h('p', { className: 'gapanalyst-empty' }, 'В «Настройке репозиториев СберТройки» нет ни одной карточки с включённым источником — выбирать нечего.')
                : h(
                    'div',
                    { className: 'gapanalyst-grid' },
                    ...draft.systems.map((system, index) => h(SystemCard, {
                      key: system.key,
                      index,
                      system,
                      cards: store.cards,
                      expanded: draft.expanded[system.key] === true,
                      choice: draft.choices[system.key],
                      invalid: store.errorIndex === index,
                      disabled: busy,
                      removable: draft.systems.length > MIN_SYSTEMS,
                      onToggle: () => toggleSystem(index),
                      onName: updateName,
                      onChoice: setChoice,
                      onAdd: addRepo,
                      onRemoveRepo: removeRepo,
                      onRemoveSystem: () => removeSystem(index),
                    })),
                  ),
          h(
            'div',
            { className: 'gapanalyst-foot' },
            noCards || loadFailed || draft.systems.length >= MAX_SYSTEMS
              ? null
              : h(
                  'button',
                  { type: 'button', className: 'gapanalyst-btn', disabled: busy, onClick: addSystem },
                  h(IconGlyph, { name: 'plus' }),
                  'Добавить систему',
                ),
            store.config === null
              ? null
              : h('button', { type: 'button', className: 'gapanalyst-btn gapanalyst-btn-danger', disabled: busy, onClick: () => void clearConfig() }, 'Убрать настройку'),
            h('span', { className: 'gapanalyst-foot-spacer' }),
            h('button', { type: 'button', className: 'gapanalyst-btn', disabled: busy, onClick: closeDialog }, 'Отмена'),
            h(
              'button',
              { type: 'button', className: 'gapanalyst-btn gapanalyst-btn-primary', disabled: busy || noCards || loadFailed, onClick: () => void saveDialog() },
              busy ? 'Сохранение…' : 'Сохранить',
            ),
          ),
        ),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register(
          { name: 'conversation.input.dock', id: 'gap-analyst-chip', order: 15, label: 'Системы для GAP-анализа' },
          GapChip,
        ))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register(
          { name: 'shell.overlay', id: 'gap-analyst-dialog', order: 40, label: 'Окно «Системы для GAP-анализа»' },
          GapDialog,
        ))
      },
    }
  },
})
