<script lang="ts">
  // Field replay: click a field, see every job done in it, and play the work
  // back with the machines that did it. Built from AgSKAN's own trails, so it
  // goes back as far as the farm has been recording. Read-only.
  import { tick } from "svelte"
  import Icon from "@iconify/svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import {
    loadAgskanFields,
    loadFieldLinks,
    loadFieldTrails,
    type AgskanField,
    type FieldLinks,
  } from "$lib/agworld/agskan"
  import {
    loadFieldJobs,
    loadJob,
    type JobFull,
    type JobRow,
  } from "$lib/agworld/jobs"
  import {
    matchParallels,
    toAgJob,
    toThreads,
    type AgJob,
    type AgThread,
  } from "$lib/agworld/parallels"
  import {
    filterPasses,
    ruleCounts,
    RULES,
    tagFor,
    toJobs,
    drawnPasses,
    toPasses,
    who,
    WORK,
    type FieldJob,
    type Pass,
    type RawTrail,
    type RuleId,
    type Work,
  } from "$lib/agworld/passes"
  import { buildClock, clockTime } from "$lib/agworld/replay"
  import {
    cropColour,
    cropsBySeason,
    seasonAt,
    seasonsIn,
    type FieldCrop,
  } from "$lib/agworld/crops"
  import { loadFieldCrops } from "$lib/agworld/fields"
  import { JOB_KINDS, num, qty, STATUS } from "$lib/agworld/format"
  import { machineFor } from "$lib/components/mapnext/machines"
  import { drawColour } from "$lib/components/mapnext/palette"
  import { boundsOf, centreOf, ringsOf } from "$lib/agworld/coverage"
  import {
    paint,
    paintStage,
    stagesOf,
    survey,
    type Survey,
  } from "$lib/agworld/ground"
  import {
    compass,
    hourAt,
    loadHourly,
    pickHours,
    summarise,
    workedHours,
    type Hour,
  } from "$lib/agworld/weather"
  import { buildReport, inputRows } from "$lib/agworld/workReport"
  import { compare } from "$lib/agworld/differences"
  import {
    cardFacts,
    inputsLine,
    sketchJob,
    leadFirst,
    sideBySide,
    type OverviewItem,
    type Sketch,
  } from "$lib/agworld/overview"
  import { forecastIcon } from "$lib/utils/weather"
  import ReplayMap from "./ReplayMap.svelte"
  import JobSheet from "./JobSheet.svelte"
  import WorkReport from "./WorkReport.svelte"
  import JobsOverview from "./JobsOverview.svelte"

  export let account: AgworldAccount

  const DAY = 86_400_000
  const RATES = [1, 2, 4, 8, 16, 32, 64, 128]
  const THIS_YEAR = new Date().getFullYear()
  const PERIODS = [
    { id: "12m", label: "Last 12 months" },
    ...[0, 1, 2].map((n) => ({
      id: String(THIS_YEAR - n),
      label: String(THIS_YEAR - n),
    })),
    { id: "all", label: "All years" },
  ]

  let fields: AgskanField[] = []
  let fieldsLoading = true
  let fieldId: string | null = null
  let period = "12m"

  let raw: RawTrail[] = []
  let loading = false
  let error: string | null = null
  let asked = 0

  // Filters.
  let rulesOn = new Set<RuleId>(RULES.map((r) => r.id))
  let operationId = ""
  let workOn = new Set<Work>()
  let person = ""

  // Replay.
  let map: ReplayMap
  let replaying = false
  let playing = false
  let rate = 1
  let cursor = 0
  let real = 0
  let working: Array<{ passId: string; speed: number }> = []
  /** Every job under way where the replay has got to. */
  let currentJobs: string[] = []
  // Dragging the bar.
  let scrubbing = false
  let resume = false
  let slide = 0
  let pickedJob: string | null = null

  // The weather while each job was done, by the full job's id. Null: none came.
  let wx: Record<string, { hours: Hour[]; source: string } | null> = {}
  let wxAsked = 0
  // The ground each job covered. Worked out a moment after the trails load.
  let ground: Survey | null = null
  let groundWait: ReturnType<typeof setTimeout> | null = null
  // Work reports: one is filed, with a picture of the map, as each job ends.
  let filed: Array<{ id: string; clip: string | null }> = []
  let reportId: string | null = null
  let reportResume = false
  /** Every job at a glance, in place of one report. */
  let allOpen = false
  /** The job on show there. */
  let ovId: string | null = null
  let filing = false
  /** The job kept in front while its picture is taken. */
  let holdJobs: string[] | null = null
  /** The picture on its way to the pile of reports. */
  let fx: {
    url: string
    x: number
    y: number
    size: number
    fly: boolean
    dx: number
    dy: number
    k: number
  } | null = null
  let stackEl: HTMLButtonElement
  let bump = false

  // Agworld's side of the same field.
  let links: FieldLinks | null = null
  let agRows: JobRow[] = []
  let agLoading = false
  let agError: string | null = null
  let agPartial = false
  let agAsked = 0
  let pickedThread: string | null = null
  /** What Agworld says is growing in the field, every season. */
  let crops: FieldCrop[] = []
  let cropsAsked = 0
  /** A job's lines (products and rates), fetched when it is first shown. */
  let detail: Record<string, JobFull | null> = {}
  const wanted = new Set<string>()
  let wait: ReturnType<typeof setTimeout> | null = null

  $: loadFields(account.linkedMapId)
  async function loadFields(mapId: string | undefined) {
    fieldsLoading = true
    fields = (await loadAgskanFields(mapId))
      .filter((f) => f.boundary)
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      )
    fieldsLoading = false
  }

  $: field = fields.find((f) => f.id === fieldId) ?? null

  function span(p: string): { from: number | null; to: number | null } {
    if (p === "all") return { from: null, to: null }
    if (p === "12m") return { from: Date.now() - 365 * DAY, to: null }
    const y = Number(p)
    return {
      from: new Date(y, 0, 1).getTime(),
      to: new Date(y + 1, 0, 1).getTime(),
    }
  }

  $: load(fieldId, period)
  async function load(id: string | null, p: string) {
    const mine = ++asked
    raw = []
    error = null
    pickedJob = null
    filed = []
    reportId = null
    allOpen = false
    ovId = null
    if (!id) return
    loading = true
    const { from, to } = span(p)
    const res = await loadFieldTrails(
      id,
      from ? new Date(from).toISOString() : null,
      to ? new Date(to).toISOString() : null,
    )
    if (mine !== asked) return
    raw = res.trails
    error = res.error
    loading = false
  }

  function pickField(id: string | null) {
    if (id === fieldId) return
    fieldId = id
    operationId = ""
    person = ""
    workOn = new Set()
  }

  $: passes = field ? toPasses(raw, field.boundary, field.areaHa) : []
  $: counts = ruleCounts(passes)
  $: hidden = passes.filter((p) => p.rule && rulesOn.has(p.rule)).length
  $: real_passes = passes.filter((p) => !(p.rule && rulesOn.has(p.rule)))

  function unique<T>(list: T[]): T[] {
    return [...new Set(list)]
  }
  $: operations = [
    ...new Map(real_passes.map((p) => [p.operationId, p.operation])),
  ].map(([id, name]) => ({ id, name }))
  $: works = unique(real_passes.map((p) => p.work)).sort(
    (a, b) => WORK[a].order - WORK[b].order,
  )
  $: people = unique(real_passes.map(who)).sort()

  $: shown = filterPasses(passes, {
    rules: rulesOn,
    operationId: operationId || null,
    work: workOn,
    who: person || null,
  })
  // A paddock done a piece at a time over a week is one job, not three.
  $: stageOf = field
    ? stagesOf(field.boundary, toJobs(real_passes))
    : new Map<string, string>()
  $: jobs = toJobs(shown, 36, stageOf)
  $: jobOf = new Map(
    jobs.flatMap((j) => drawnPasses(j).map((p) => [p.id, j.id] as const)),
  )
  $: byId = new Map(shown.map((p) => [p.id, p]))
  $: clock = buildClock(shown, (p) => jobOf.get(p.id) ?? null)
  $: look = new Map(
    shown.map((p) => [
      p.id,
      { colour: drawColour(p.colour), tag: tagFor(p.operator) },
    ]),
  )
  $: totalHa = shown.reduce((n, p) => n + p.areaHa, 0)

  // Anything that changes what is on the map puts the replay away. This sits
  // above everything that reads the replay's state, so those see it stopped.
  $: if (shown) stop()

  // --- Agworld's plans and actuals for the same field ---
  $: loadLinks(account)
  async function loadLinks(a: AgworldAccount) {
    links = null
    links = await loadFieldLinks(a)
  }
  $: link = links && fieldId ? (links.byAgskanField.get(fieldId) ?? null) : null
  $: loadAgworld(link?.agworldFieldId ?? null, period)
  async function loadAgworld(agworldField: string | null, p: string) {
    const mine = ++agAsked
    agRows = []
    agError = null
    agPartial = false
    pickedThread = null
    agLoading = !!agworldField
    if (!agworldField) return
    const { from, to } = span(p)
    const res = await loadFieldJobs(account, agworldField, from, to)
    if (mine !== agAsked) return
    agRows = res.rows
    agError = res.ok ? null : (res.error ?? "Agworld did not answer")
    agPartial = res.partial
    agLoading = false
  }

  $: loadCrops(link?.agworldFieldId ?? null)
  async function loadCrops(agworldField: string | null) {
    const mine = ++cropsAsked
    crops = []
    if (!agworldField) return
    const res = await loadFieldCrops(account, agworldField)
    if (mine === cropsAsked) crops = res.crops
  }
  // One badge for each season the period touches; the replay lights up the
  // season it is in.
  $: seasonCrops = seasonsIn(
    cropsBySeason(crops),
    span(period).from,
    span(period).to ?? Date.now(),
  ).slice(-4)
  $: seasonNow = replaying && real ? seasonAt(seasonCrops, real) : null
  const cropWord = (names: string[]) => {
    const first = names[0].split(/[\s(,-]/)[0]
    const short = first.length > 9 ? first.slice(0, 8) + "…" : first
    return names.length > 1 ? `${short} +${names.length - 1}` : short
  }

  function inPeriod(t: AgThread, p: string): boolean {
    const { from, to } = span(p)
    if (t.from === null) return true
    return (
      (from === null || (t.to ?? t.from) >= from) &&
      (to === null || t.from < to)
    )
  }
  $: threads = toThreads(agRows.map(toAgJob)).filter((t) => inPeriod(t, period))
  // Matched against all the real work in the field, so a filter on the list
  // never makes a recorded job look unrecorded.
  $: allJobs = toJobs(real_passes, 36, stageOf)
  $: par = matchParallels(allJobs, threads)
  $: jobOfPass = new Map(
    allJobs.flatMap((a) => drawnPasses(a).map((p) => [p.id, a.id] as const)),
  )
  $: fullOf = new Map(
    jobs.map((j) => [j.id, jobOfPass.get(j.passes[0]?.id ?? "") ?? null]),
  )
  $: shownOfFull = new Map(
    jobs.flatMap((j) => {
      const full = fullOf.get(j.id)
      return full ? [[full, j] as const] : []
    }),
  )
  const parFor = (j: FieldJob, p: typeof par, f: typeof fullOf) =>
    p.byJob.get(f.get(j.id) ?? "") ?? null
  $: agworldOnly = par.agworldOnly.filter(
    (t) =>
      !workOn.size || (t.work && t.work !== "Inputs" && workOn.has(t.work)),
  )
  $: agReady = !!link && !agLoading && !agError

  const leadOf = (t: AgThread): AgJob =>
    t.actuals[0] ?? t.plans[t.plans.length - 1]
  const statusOf = (a: AgJob) => STATUS[a.status]?.label ?? a.status
  const rateOf = (v: unknown) => {
    const q = qty(v)
    return q && q !== "–" ? ` · ${q}` : ""
  }
  const opsOf = (j: FieldJob) =>
    unique(j.passes.map((p) => p.operation)).join(", ")

  // Where each job sits on the replay clock. Jobs that overlap there were
  // happening at the same time, and each gets its own card.
  $: windows = clock
    ? jobs.map((j) => ({
        id: j.id,
        from: clockTime(
          clock,
          Math.min(...drawnPasses(j).map((p) => p.points[0].t)),
        ),
        to: clockTime(
          clock,
          Math.max(
            ...drawnPasses(j).map((p) => p.points[p.points.length - 1].t),
          ),
        ),
      }))
    : []
  function jobsAt(w: typeof windows, at: number): string[] {
    const inside = w.filter((x) => at >= x.from && at <= x.to)
    if (inside.length) return inside.map((x) => x.id)
    // Between jobs: stay on the one just finished.
    const last = w.filter((x) => x.to < at).sort((a, b) => b.to - a.to)[0]
    return last ? [last.id] : []
  }
  $: {
    const next = replaying ? jobsAt(windows, cursor) : []
    if (next.join("|") !== currentJobs.join("|")) currentJobs = next
  }
  $: frontJobs =
    holdJobs ?? (replaying ? currentJobs : pickedJob ? [pickedJob] : [])

  // The cards on the map: one for each job in front, or one for an Agworld
  // record that has no trail.
  $: cards = jobs
    .filter((j) => frontJobs.includes(j.id))
    .slice(0, 3)
    .map((job) => {
      const p = parFor(job, par, fullOf)
      return {
        job,
        verdict: p?.verdict ?? null,
        threads: p ? p.threads.map((x) => x.thread) : [],
      }
    })
  $: loneThread = cards.length
    ? null
    : (threads.find((t) => t.id === pickedThread) ?? null)
  $: frontThreads = [
    ...cards.flatMap((c) => c.threads),
    ...(loneThread ? [loneThread] : []),
  ]
  $: want(
    agReady
      ? [...cards.map((c) => c.threads[0]), loneThread]
          .filter((t): t is AgThread => !!t)
          .map((t) => leadOf(t).id)
      : [],
  )
  function want(ids: string[]) {
    if (wait) clearTimeout(wait)
    const fresh = ids.filter((id) => !wanted.has(id))
    if (!fresh.length) return
    // While a replay runs jobs go by quickly: only ask about ones that stay.
    wait = setTimeout(
      () => {
        for (const id of fresh) {
          wanted.add(id)
          loadJob(account, id).then(
            (full) => (detail = { ...detail, [id]: full }),
          )
        }
      },
      replaying && playing ? 900 : 50,
    )
  }

  // A card opened up: its Agworld records in full, one at a time.
  interface Sheet {
    head: string
    sub: string
    colour: string | null
    records: AgJob[]
  }
  let sheet: Sheet | null = null
  let sheetId = ""
  let sheetResume = false
  function openSheet(of: AgThread[], job: FieldJob | null) {
    const records = of.flatMap((t) => [...t.plans, ...t.actuals])
    if (!records.length) return
    sheet = {
      head: job ? job.work : "In Agworld only",
      sub: job
        ? `${when(job)} · ${job.people.join(", ")} · ${num(job.areaHa, 0)} ha`
        : "No trail in this field",
      colour: job ? WORK[job.work].colour : null,
      records,
    }
    sheetId = leadOf(of[0]).id
    // The replay waits while a record is being read.
    sheetResume = playing
    playing = false
  }
  function closeSheet() {
    if (!sheet) return
    sheet = null
    if (sheetResume && replaying) playing = true
    sheetResume = false
  }

  function pickThread(t: AgThread) {
    const full = par.jobOfThread.get(t.id)
    const j = full ? shownOfFull.get(full) : null
    if (j) {
      pickedThread = null
      if (replaying) playJob(j)
      else pickedJob = j.id
    } else {
      pickedJob = null
      pickedThread = pickedThread === t.id ? null : t.id
    }
  }

  function stop() {
    replaying = false
    playing = false
    cursor = 0
    working = []
    scrubbing = false
    resume = false
    holdJobs = null
    fx = null
  }

  function toggleRule(id: RuleId) {
    rulesOn.has(id) ? rulesOn.delete(id) : rulesOn.add(id)
    rulesOn = new Set(rulesOn)
  }
  function toggleWork(w: Work) {
    workOn.has(w) ? workOn.delete(w) : workOn.add(w)
    workOn = new Set(workOn)
  }

  /** A pace that plays everything on screen in about two minutes. */
  function fitRate() {
    if (!clock) return 1
    return (
      RATES.find((r) => clock!.seconds / r <= 120) ?? RATES[RATES.length - 1]
    )
  }

  /** Set when the replay is moved by hand: the jobs skipped over are not filed. */
  let jumped = false
  function jump(to: number) {
    jumped = true
    map.seek(to)
  }

  async function play(from?: number) {
    if (!clock) return
    if (!replaying) {
      replaying = true
      rate = fitRate()
      await tick()
    }
    if (from !== undefined) jump(from)
    else if (cursor >= clock.total - 1) jump(0)
    playing = true
  }

  function playJob(job: FieldJob) {
    if (!clock) return
    pickedJob = job.id
    const first = Math.min(...drawnPasses(job).map((p) => p.points[0].t))
    play(clockTime(clock, first))
  }

  function pickJob(job: FieldJob) {
    if (replaying) return playJob(job)
    pickedThread = null
    pickedJob = pickedJob === job.id ? null : job.id
  }

  // The bar follows the replay, except while it is being dragged.
  $: if (!scrubbing)
    slide = clock && replaying ? Math.round((cursor / clock.total) * 1000) : 0

  /** Taking hold of the bar: the replay waits until it is let go. */
  function grab() {
    if (!clock || scrubbing) return
    scrubbing = true
    resume = playing
    playing = false
  }
  function scrub(e: Event) {
    if (!clock) return
    slide = Number((e.currentTarget as HTMLInputElement).value)
    if (!replaying) {
      replaying = true
      rate = fitRate()
    }
    jump((slide / 1000) * clock.total)
  }
  function release() {
    if (!scrubbing) return
    scrubbing = false
    if (resume) playing = true
    resume = false
  }

  // The line across the year strip can be dragged, or the strip tapped, to
  // go to that date.
  let zone: HTMLDivElement
  /** The date under the finger while the line is being dragged. */
  let dragT: number | null = null
  let lineMoved = false
  function lineTo(x: number) {
    if (!axis || !zone || !clock) return
    const box = zone.getBoundingClientRect()
    if (box.width <= 0) return
    const f = Math.min(1, Math.max(0, (x - box.left) / box.width))
    dragT = axis.from + f * (axis.to - axis.from)
    if (!replaying) {
      replaying = true
      rate = fitRate()
    }
    const to = clockTime(clock, dragT)
    slide = Math.round((to / clock.total) * 1000)
    jump(to)
  }
  function lineDown(e: PointerEvent) {
    if (!clock || !zone || e.button !== 0) return
    if (e.clientX < zone.getBoundingClientRect().left - 4) return
    const startX = e.clientX
    const onJob = !!(e.target as HTMLElement).closest("button")
    lineMoved = false
    const move = (m: PointerEvent) => {
      if (!lineMoved) {
        if (Math.abs(m.clientX - startX) < 4) return
        lineMoved = true
        grab()
      }
      lineTo(m.clientX)
    }
    const up = (u: PointerEvent) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
      // A tap on an empty part of the strip goes there too.
      if (!lineMoved && !onJob) {
        grab()
        lineTo(u.clientX)
      }
      dragT = null
      release()
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
  }
  /** Letting go of a drag over a job is not a click on that job. */
  function lineClick(e: MouseEvent) {
    if (!lineMoved) return
    lineMoved = false
    e.stopPropagation()
    e.preventDefault()
  }

  function step(by: number) {
    const i = RATES.indexOf(rate) + by
    if (i >= 0 && i < RATES.length) rate = RATES[i]
  }

  function onTick(e: CustomEvent) {
    const before = cursor
    cursor = e.detail.cursor
    real = e.detail.real
    working = e.detail.working
    const moved = jumped
    jumped = false
    if (playing && !scrubbing && !filing && !moved && cursor > before) {
      const ended = windows
        .filter((w) => w.to > before && w.to <= cursor)
        .map((w) => w.id)
      if (ended.length) file(ended)
    }
  }
  function onDone() {
    playing = false
    if (clock) file(jobsAt(windows, clock.total))
  }

  // --- Weather ---
  $: loadWeather(field, allJobs)
  async function loadWeather(f: AgskanField | null, list: FieldJob[]) {
    const mine = ++wxAsked
    wx = {}
    const centre = f ? centreOf(boundsOf(ringsOf(f.boundary))) : null
    if (!centre) return
    for (const job of list) {
      const res = await loadHourly(centre, job.start, job.end)
      if (mine !== wxAsked) return
      wx = {
        ...wx,
        [job.id]: res.error ? null : { hours: res.hours, source: res.source },
      }
    }
  }
  const fullJob = (j: FieldJob): FieldJob =>
    allJobs.find((a) => a.id === fullOf.get(j.id)) ?? j
  /** The weather to show on a job's card: that hour's, or the job's as a whole. */
  function wxOf(
    job: FieldJob,
    all: typeof wx,
    t: number,
  ): { code: number | null; text: string } | null {
    const full = fullJob(job)
    const entry = all[full.id]
    if (!entry) return null
    const h = t ? hourAt(entry.hours, t) : null
    if (h && h.temp !== null)
      return {
        code: h.code,
        text: [
          `${Math.round(h.temp)}°`,
          h.wind !== null
            ? `${compass(h.windDeg)} ${Math.round(h.wind)} km/h`
            : "",
          (h.rain ?? 0) > 0.05 ? `${num(h.rain, 1)} mm` : "",
        ]
          .filter(Boolean)
          .join(" · "),
      }
    const sum = summarise(pickHours(entry.hours, workedHours(full.passes)))
    if (!sum || sum.tempMin === null || sum.tempMax === null) return null
    const lo = Math.round(sum.tempMin)
    const hi = Math.round(sum.tempMax)
    return {
      code: sum.code,
      text: [
        lo === hi ? `${lo}°` : `${lo}–${hi}°`,
        sum.windAvg !== null
          ? `${sum.windFrom} ${Math.round(sum.windAvg)} km/h`
          : "",
        sum.rain > 0.05 ? `${num(sum.rain, 1)} mm` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    }
  }

  // --- Ground covered ---
  $: planGround(field, allJobs)
  function planGround(f: AgskanField | null, list: FieldJob[]) {
    ground = null
    if (groundWait) clearTimeout(groundWait)
    if (!f || !list.length) return
    groundWait = setTimeout(() => (ground = survey(f.boundary, list)), 700)
  }
  const rgb = (hex: string): [number, number, number] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ]
  let pics = new Map<string, string>()
  let picsFor: Survey | null = null
  /** A picture of the grid, kept so it is drawn once. */
  function drawn(
    s: Survey,
    key: string,
    make: () => Uint8ClampedArray | null,
  ): string | null {
    if (picsFor !== s) {
      pics = new Map()
      picsFor = s
    }
    const have = pics.get(key)
    if (have) return have
    if (typeof document === "undefined") return null
    const data = make()
    const canvas = document.createElement("canvas")
    canvas.width = s.grid.cols
    canvas.height = s.grid.rows
    const ctx = canvas.getContext("2d")
    if (!data || !ctx) return null
    const image = ctx.createImageData(s.grid.cols, s.grid.rows)
    image.data.set(data)
    ctx.putImageData(image, 0, 0)
    const url = canvas.toDataURL("image/png")
    pics.set(key, url)
    return url
  }
  const MISSED: [number, number, number] = [63, 63, 70]
  const NEVER: [number, number, number] = [24, 32, 44]
  function pictureOf(s: Survey, job: FieldJob): string | null {
    const g = s.byJob.get(job.id)
    if (!g) return null
    return drawn(s, job.id, () =>
      paint(s, g, {
        once: rgb(WORK[job.work].colour),
        twice: [253, 230, 138],
        missed: MISSED,
        never: NEVER,
      }),
    )
  }
  /** One picture a part: that part bright, the parts before it dim. */
  function partPictures(s: Survey, job: FieldJob): string[] {
    if (job.parts.length < 2) return []
    const now = rgb(WORK[job.work].colour)
    const before = now.map((v, i) =>
      Math.round(v * 0.38 + MISSED[i] * 0.62),
    ) as [number, number, number]
    return job.parts.map(
      (_, i) =>
        drawn(s, `${job.id}#${i}`, () =>
          paintStage(s, job.id, i, {
            now,
            before,
            missed: MISSED,
            never: NEVER,
          }),
        ) ?? "",
    )
  }

  // --- Work reports ---
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
  /** Take the map's picture for each job that just ended and file its report. */
  async function file(ids: string[]) {
    const fresh = ids.filter((id) => !filed.some((x) => x.id === id))
    if (filing || !fresh.length) return
    filing = true
    const was = playing
    playing = false
    for (const id of fresh) {
      holdJobs = [id]
      await tick()
      const shot = (await map?.snap()) ?? null
      if (!replaying) break
      if (shot) {
        fx = { ...shot, fly: false, dx: 0, dy: 0, k: 1 }
        await sleep(700)
        if (!replaying) break
        const host = (stackEl?.offsetParent as HTMLElement | null) ?? null
        const to = stackEl?.getBoundingClientRect()
        const box = host?.getBoundingClientRect()
        if (to && box)
          fx = {
            ...fx!,
            fly: true,
            dx: to.left - box.left + to.width / 2 - (shot.x + shot.size / 2),
            dy: to.top - box.top + 24 - (shot.y + shot.size / 2),
            k: 38 / shot.size,
          }
        await sleep(720)
      }
      filed = [...filed, { id, clip: shot?.url ?? null }]
      fx = null
      bump = true
      setTimeout(() => (bump = false), 450)
    }
    fx = null
    holdJobs = null
    filing = false
    if (was && replaying && !reportId && !sheet) playing = true
  }

  function need(id: string) {
    if (wanted.has(id)) return
    wanted.add(id)
    loadJob(account, id).then((full) => (detail = { ...detail, [id]: full }))
  }
  /** Which side of the report is up: "agskan", "diff" or an Agworld record's id. */
  let reportTab = "agskan"
  /** Bring the tab that is up into view: on a phone the row scrolls. */
  function inView(node: HTMLElement, on: boolean) {
    const go = (v: boolean) => {
      if (v) node.scrollIntoView({ block: "nearest", inline: "nearest" })
    }
    go(on)
    return { update: go }
  }
  async function openReport(id: string) {
    allOpen = false
    reportId = id
    reportTab = "agskan"
    if (playing) {
      reportResume = true
      playing = false
    }
    if (!ground && field) ground = survey(field.boundary, allJobs)
    // Outside a replay there is no picture yet: bring the job forward and
    // take one.
    if (!replaying && !filed.some((x) => x.id === id)) {
      pickedThread = null
      pickedJob = id
      await tick()
      await sleep(300)
      const shot = (await map?.snap()) ?? null
      if (shot && !filed.some((x) => x.id === id))
        filed = [...filed, { id, clip: shot.url }]
    }
  }
  function closeReport() {
    if (!reportId && !allOpen) return
    reportId = null
    allOpen = false
    if (reportResume && replaying) playing = true
    reportResume = false
  }
  $: reportJob = reportId ? (jobs.find((j) => j.id === reportId) ?? null) : null
  $: reportFull = reportJob ? fullJob(reportJob) : null
  $: report = reportFull
    ? buildReport(
        reportFull,
        ground,
        wx[reportFull.id] ?? null,
        field?.areaHa ?? null,
      )
    : null
  $: reportPar = reportJob && agReady ? parFor(reportJob, par, fullOf) : null
  $: reportThread = reportPar?.threads[0]?.thread ?? null
  $: reportLead = reportThread ? leadOf(reportThread) : null
  $: if (reportLead) need(reportLead.id)
  // A job done over several days often has an actual for each of them.
  $: for (const a of reportThread?.actuals ?? []) need(a.id)
  $: reportPlan = reportThread?.plans[reportThread.plans.length - 1] ?? null
  $: if (reportPlan) need(reportPlan.id)
  $: reportRecords = reportThread
    ? [...reportThread.plans, ...reportThread.actuals]
    : []
  $: if (reportTab !== "agskan" && !reportRecords.length) reportTab = "agskan"
  $: reportPic = ground && reportFull ? pictureOf(ground, reportFull) : null
  $: reportParts = ground && reportFull ? partPictures(ground, reportFull) : []
  $: reportClip = filed.find((x) => x.id === reportId)?.clip ?? null
  $: reportCrop = (() => {
    if (!reportJob) return null
    const s = seasonAt(cropsBySeason(crops), reportJob.start)
    return s ? `${s.crops.join(" + ")} ${s.year}` : null
  })()
  $: reportWx = !reportFull
    ? ("wait" as const)
    : reportFull.id in wx
      ? wx[reportFull.id]
        ? ("ok" as const)
        : ("fail" as const)
      : ("wait" as const)
  $: lastClip = [...filed].reverse().find((x) => x.clip)?.clip ?? null

  // --- Every job, one at a time on one map ---
  function openAll() {
    // Start on the job that was being looked at.
    ovId = reportId ?? pickedJob ?? currentJobs[0] ?? ovId
    allOpen = true
    reportId = null
    if (playing) {
      reportResume = true
      playing = false
    }
    if (!ground && field) ground = survey(field.boundary, allJobs)
  }
  let sketches = new Map<string, Sketch | null>()
  let sketchesFor: unknown = null
  /** A job's drawing, kept so it is worked out once. */
  function sketchOf(boundary: any, job: FieldJob, key: unknown) {
    if (sketchesFor !== key) {
      sketches = new Map()
      sketchesFor = key
    }
    if (!sketches.has(job.id))
      sketches.set(job.id, sketchJob(boundary, drawnPasses(job)))
    return sketches.get(job.id) ?? null
  }
  /** The Agworld records a job's inputs are read from: what was recorded, else the plan. */
  const inputIds = (t: AgThread | null) =>
    !t
      ? []
      : t.actuals.length
        ? t.actuals.map((a) => a.id)
        : t.plans.slice(-1).map((p) => p.id)
  /** The jobs, oldest first. */
  let overview: OverviewItem[] = []
  $: {
    const f = allOpen ? field : null
    overview = !f
      ? []
      : [...jobs]
          .sort((a, b) => a.start - b.start)
          .map((j) => {
            const full = allJobs.find((a) => a.id === fullOf.get(j.id)) ?? j
            const p = agReady ? (par.byJob.get(full.id) ?? null) : null
            const ids = inputIds(p?.threads[0]?.thread ?? null)
            const fulls = ids.map((id) => detail[id])
            const rep = buildReport(
              full,
              ground,
              wx[full.id] ?? null,
              f.areaHa ?? null,
            )
            return {
              id: j.id,
              work: j.work,
              colour: WORK[j.work].colour,
              when: when(j) + inParts(j),
              day: dm(j.start),
              sketch: sketchOf(f.boundary, full, allJobs),
              passes: drawnPasses(full),
              colours: drawnPasses(full).map((x) => drawColour(x.colour)),
              report: rep,
              facts: cardFacts(rep),
              inputs:
                !ids.length || p?.verdict === "aside"
                  ? null
                  : fulls.some((x) => x === undefined)
                    ? inputsLine(null)
                    : inputsLine(
                        leadFirst(
                          inputRows(fulls.filter((x): x is JobFull => !!x)),
                        ).map((r) => r.name),
                      ),
            }
          })
  }
  $: ovItem = overview.find((x) => x.id === ovId) ?? overview[0] ?? null
  /** Agworld's plan and actuals for the job on show. */
  $: ovThread = (() => {
    const j = ovItem && agReady ? jobs.find((x) => x.id === ovItem.id) : null
    const p = j ? parFor(j, par, fullOf) : null
    return p && p.verdict !== "aside" ? (p.threads[0]?.thread ?? null) : null
  })()
  $: ovPlan = ovThread?.plans[ovThread.plans.length - 1] ?? null
  // Only the job on show is read in full.
  $: if (ovPlan) need(ovPlan.id)
  $: for (const a of ovThread?.actuals ?? []) need(a.id)
  $: ovSides = ovItem
    ? sideBySide(
        compare({
          report: ovItem.report,
          plan: ovPlan,
          planFull: ovPlan ? (detail[ovPlan.id] ?? null) : null,
          actuals: ovThread?.actuals ?? [],
          actualFulls: (ovThread?.actuals ?? [])
            .map((a) => detail[a.id])
            .filter((x): x is JobFull => !!x),
          machines: [],
          weather: "",
        }),
        ovItem.facts,
        ovItem.inputs?.text ?? null,
      )
    : null
  /** What Agworld calls the job on show: the actual's name, else the plan's. */
  $: ovTitle = (() => {
    const job = ovThread?.actuals[ovThread.actuals.length - 1] ?? ovPlan
    if (!ovThread || !job) return null
    const kind =
      job.kind === "actual"
        ? "Agworld actual"
        : job.kind === "work_order"
          ? "Agworld work order"
          : job.kind === "recommendation"
            ? "Agworld recommendation"
            : "Agworld plan"
    return { text: job.name || ovThread.title, kind }
  })()
  /** What was growing in the paddock when the job on show was done. */
  $: ovCrop = (() => {
    if (!ovItem) return null
    const s = seasonAt(cropsBySeason(crops), ovItem.report.start)
    return s
      ? {
          name: s.crops.join(" + "),
          year: s.year,
          colour: cropColour(s.crops[0]),
        }
      : null
  })()
  /** Every input Agworld holds for the job on show. Null until they are read. */
  $: ovInputs = (() => {
    const ids = inputIds(ovThread)
    if (!ids.length) return null
    const fulls = ids.map((id) => detail[id])
    if (fulls.some((x) => x === undefined)) return null
    return leadFirst(inputRows(fulls.filter((x): x is JobFull => !!x)))
  })()
  $: ovNote = !links
    ? "Checking Agworld…"
    : !link
      ? "No Agworld field lines up with this one."
      : agLoading
        ? "Reading Agworld…"
        : agError
          ? "Agworld did not answer."
          : ovItem && !ovThread
            ? "Nothing planned or recorded in Agworld for this job."
            : ""

  // --- Words ---
  const dm = (t: number) =>
    new Date(t).toLocaleDateString("en-AU", { day: "numeric", month: "short" })
  const dmy = (t: number) =>
    new Date(t).toLocaleDateString("en-AU", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
  const hm = (t: number) =>
    new Date(t).toLocaleTimeString("en-AU", {
      hour: "numeric",
      minute: "2-digit",
    })
  function when(job: FieldJob): string {
    const a = new Date(job.start)
    const b = new Date(job.end)
    if (a.toDateString() === b.toDateString()) return dmy(job.start)
    return a.getFullYear() === b.getFullYear()
      ? `${dm(job.start)} – ${dmy(job.end)}`
      : `${dmy(job.start)} – ${dmy(job.end)}`
  }
  /** " · 3 parts" for a job done in stages. */
  const inParts = (job: FieldJob) =>
    job.parts.length > 1 ? ` · ${job.parts.length} parts` : ""
  const hours = (s: number) =>
    s < 3600
      ? `${Math.max(1, Math.round(s / 60))} min`
      : `${num(s / 3600, 1)} h`
  const machines = (job: FieldJob) =>
    job.arts.map((a) => machineFor(a).label).join(", ")

  // --- The year at a glance ---
  $: axis = (() => {
    const s = span(period)
    let from = s.from
    let to = s.to ?? (s.from ? Date.now() : null)
    if (from === null || to === null) {
      if (!shown.length) return null
      from = Math.min(...shown.map((p) => p.start)) - 5 * DAY
      to = Math.max(...shown.map((p) => p.end)) + 5 * DAY
    }
    const months: Array<{ at: number; label: string }> = []
    const d = new Date(from)
    d.setDate(1)
    d.setHours(0, 0, 0, 0)
    const many = (to - from) / DAY > 430
    while (d.getTime() < to) {
      if (d.getTime() >= from) {
        months.push({
          at: (d.getTime() - from) / (to - from),
          label: many
            ? d.getMonth() === 0
              ? String(d.getFullYear())
              : ""
            : d.toLocaleDateString("en-AU", { month: "short" })[0],
        })
      }
      d.setMonth(d.getMonth() + 1)
    }
    return { from, to, months }
  })()
  $: rows = works
    .map((w) => ({ work: w, jobs: jobs.filter((j) => j.work === w) }))
    .filter((r) => r.jobs.length)
  const at = (t: number) =>
    axis
      ? Math.min(
          100,
          Math.max(0, ((t - axis.from) / (axis.to - axis.from)) * 100),
        )
      : 0
  const onClock = (t: number) =>
    clock ? (clockTime(clock, t) / clock.total) * 100 : 0
</script>

{#if !account.linkedMapId}
  <div class="card-x text-center">
    <p class="muted text-sm">
      This Agworld account is not linked to an AgSKAN map yet.
    </p>
  </div>
{:else}
  <div class="rp-bar">
    <select
      class="select select-bordered select-sm"
      aria-label="Field"
      value={fieldId ?? ""}
      on:change={(e) => pickField(e.currentTarget.value || null)}
    >
      <option value=""
        >{fieldsLoading ? "Loading fields" : "Pick a field"}</option
      >
      {#each fields as f (f.id)}
        <option value={f.id}>{f.name}</option>
      {/each}
    </select>
    <select
      class="select select-bordered select-sm"
      aria-label="Period"
      bind:value={period}
    >
      {#each PERIODS as p (p.id)}
        <option value={p.id}>{p.label}</option>
      {/each}
    </select>
    {#if field}
      <span class="muted text-xs">
        {field.name}{field.areaHa ? ` · ${num(field.areaHa, 0)} ha` : ""}
      </span>
    {/if}
  </div>

  <div class="rp-grid">
    <div class="rp-stage">
      <div class="rp-map">
        <ReplayMap
          bind:this={map}
          {fields}
          selectedId={fieldId}
          {clock}
          {look}
          {replaying}
          {playing}
          {rate}
          focusJobs={frontJobs}
          on:pick={(e) => pickField(e.detail)}
          on:tick={onTick}
          on:done={onDone}
        >
          {#if !field}
            <div class="rp-hint">Click a field</div>
          {:else if loading}
            <div class="rp-hint">
              <span class="loading loading-spinner loading-xs"></span> Finding
              the work in {field.name}
            </div>
          {/if}

          {#if field && !loading && (cards.length || loneThread)}
            <div class="rp-cards">
              {#each cards as c (c.job.id)}
                {@const opens =
                  agReady && c.verdict !== "aside" && c.threads.length > 0}
                {@const sky = wxOf(c.job, wx, replaying ? real : 0)}
                <!-- svelte-ignore a11y-no-static-element-interactions a11y-no-noninteractive-tabindex -->
                <div
                  class="rp-info"
                  class:rp-opens={opens}
                  role={opens ? "button" : undefined}
                  tabindex={opens ? 0 : undefined}
                  on:click={() => opens && openSheet(c.threads, c.job)}
                  on:keydown={(e) =>
                    opens && e.key === "Enter" && openSheet(c.threads, c.job)}
                >
                  <p class="rp-info-h">
                    <i style="background:{WORK[c.job.work].colour}"></i>
                    <b>{c.job.work}</b>
                    <span>{when(c.job)}</span>
                  </p>
                  <p class="rp-info-l">Operation: {opsOf(c.job)}</p>
                  <p class="rp-info-l">
                    {c.job.people.join(", ")} · {num(c.job.areaHa, 0)} ha
                  </p>
                  <p class="rp-info-wx">
                    {#if sky}
                      <span class="rp-sky">{@html forecastIcon(sky.code)}</span>
                      <span>{sky.text}</span>
                    {/if}
                    <button
                      class="rp-rep"
                      on:click|stopPropagation={() => openReport(c.job.id)}
                      >Work report ›</button
                    >
                  </p>
                  {#if link && c.verdict !== "aside"}
                    <div class="rp-info-ag">
                      <p class="rp-info-k">
                        Agworld
                        {#if opens}<span class="rp-more">Open ›</span>{/if}
                      </p>
                      {#if agLoading}
                        <p class="rp-info-l">Reading Agworld…</p>
                      {:else if agError}
                        <p class="rp-info-l">Agworld did not answer</p>
                      {:else if !c.threads.length}
                        <p class="rp-info-l">Nothing planned or recorded</p>
                      {:else}
                        {@const lead = leadOf(c.threads[0]).id}
                        {#each c.threads.slice(0, 2) as t (t.id)}
                          {#each [...t.plans, ...t.actuals] as x (x.id)}
                            <p class="rp-info-l">
                              <b class:act={x.kind === "actual"}
                                >{JOB_KINDS[x.kind].label}</b
                              >
                              {x.name} · {x.from ? dm(x.from) : "no date"} · {statusOf(
                                x,
                              )}
                            </p>
                          {/each}
                        {/each}
                        {#each (detail[lead]?.lines ?? []).slice(0, cards.length > 1 ? 2 : 4) as l (l.id)}
                          <p class="rp-info-l rp-info-line">
                            {l.name}{rateOf(l.rate)}
                          </p>
                        {/each}
                      {/if}
                    </div>
                  {/if}
                </div>
              {/each}
              {#if loneThread}
                {@const lead = leadOf(loneThread).id}
                <!-- svelte-ignore a11y-no-static-element-interactions -->
                <div
                  class="rp-info rp-opens"
                  role="button"
                  tabindex="0"
                  on:click={() => loneThread && openSheet([loneThread], null)}
                  on:keydown={(e) =>
                    e.key === "Enter" &&
                    loneThread &&
                    openSheet([loneThread], null)}
                >
                  <p class="rp-info-k">
                    Agworld only: no trail here
                    <span class="rp-more">Open ›</span>
                  </p>
                  {#each [...loneThread.plans, ...loneThread.actuals] as x (x.id)}
                    <p class="rp-info-l">
                      <b class:act={x.kind === "actual"}
                        >{JOB_KINDS[x.kind].label}</b
                      >
                      {x.name} · {x.from ? dm(x.from) : "no date"} · {statusOf(
                        x,
                      )}
                    </p>
                  {/each}
                  {#each (detail[lead]?.lines ?? []).slice(0, 4) as l (l.id)}
                    <p class="rp-info-l rp-info-line">
                      {l.name}{rateOf(l.rate)}
                    </p>
                  {/each}
                </div>
              {/if}
            </div>
          {/if}

          {#if field && !loading && (filed.length || replaying)}
            <button
              class="rp-stack"
              class:bump
              class:empty={!filed.length}
              bind:this={stackEl}
              disabled={!filed.length}
              on:click={() => openReport(filed[filed.length - 1].id)}
              aria-label="Work reports"
              title="Work reports"
            >
              <span class="rp-page">
                {#if lastClip}
                  <img src={lastClip} alt="" />
                {:else}
                  <Icon
                    icon="solar:document-text-bold-duotone"
                    width="18"
                    height="18"
                  />
                {/if}
              </span>
              <span class="rp-stack-t">
                <b>{filed.length}</b>
                {filed.length === 1 ? "report" : "reports"}
              </span>
            </button>
          {/if}
          {#if fx}
            <div
              class="rp-fx"
              class:fly={fx.fly}
              style="left:{fx.x}px;top:{fx.y}px;width:{fx.size}px;height:{fx.size}px;--dx:{fx.dx}px;--dy:{fx.dy}px;--k:{fx.k}"
            >
              <img src={fx.url} alt="" />
            </div>
          {/if}

          {#if field && seasonCrops.length}
            <div class="rp-crops">
              {#each seasonCrops as c (c.from)}
                <div
                  class="rp-crop"
                  class:dim={seasonNow && seasonNow !== c}
                  class:now={seasonNow === c}
                  style="background:{cropColour(c.crops[0])}"
                  title="{c.crops.join(' + ')}: {c.year} season, from Agworld"
                >
                  <b>{cropWord(c.crops)}</b>
                  <span>{c.year}</span>
                </div>
              {/each}
            </div>
          {/if}
        </ReplayMap>
      </div>
      {#if field && clock && !loading}
        <div class="rp-dock">
          <div class="rp-ctl">
            <button
              class="rp-go"
              on:click={() => (playing ? (playing = false) : play())}
              aria-label={playing ? "Pause" : "Replay"}
            >
              <Icon
                icon={playing ? "solar:pause-bold" : "solar:play-bold"}
                width="18"
                height="18"
              />
            </button>
            {#if replaying}
              <div class="rp-when">
                <b>{real ? dmy(real) : ""}</b>
                <span>{real ? hm(real) : ""}</span>
              </div>
            {:else}
              <span class="rp-lead">
                {jobs.length} job{jobs.length === 1 ? "" : "s"}
                <span>Press play, or drag across the bars</span>
              </span>
            {/if}
            <div class="rp-track">
              <div class="rp-strip">
                {#each jobs as j (j.id)}
                  <span
                    style="left:{onClock(j.start)}%;width:{Math.max(
                      0.6,
                      onClock(j.end) - onClock(j.start),
                    )}%;background:{WORK[j.work].colour}"
                  ></span>
                {/each}
              </div>
              <input
                type="range"
                min="0"
                max="1000"
                value={slide}
                on:pointerdown={grab}
                on:input={scrub}
                on:change={release}
                on:pointerup={release}
                on:pointercancel={release}
                aria-label="Drag to move through the work"
              />
            </div>
            {#if replaying}
              <div class="rp-rate">
                <button
                  on:click={() => step(-1)}
                  disabled={rate === RATES[0]}
                  aria-label="Slower">−</button
                >
                <span>{rate}×</span>
                <button
                  on:click={() => step(1)}
                  disabled={rate === RATES[RATES.length - 1]}
                  aria-label="Faster">+</button
                >
              </div>
              <button
                class="rp-x"
                on:click={stop}
                aria-label="Show all the work"
              >
                <Icon icon="solar:close-circle-bold" width="20" height="20" />
              </button>
            {/if}
          </div>
          {#if axis && rows.length}
            <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
            <div
              class="rp-year"
              on:pointerdown={lineDown}
              on:click|capture={lineClick}
            >
              <div class="rp-zone" bind:this={zone}>
                {#if dragT !== null || (replaying && real)}
                  <span
                    class="rp-nowline"
                    class:held={dragT !== null}
                    style="left:{at(dragT ?? real)}%"
                  ></span>
                {/if}
              </div>
              {#each rows as r (r.work)}
                <div class="rp-row">
                  <span class="rp-rowname">{r.work}</span>
                  <div class="rp-lane">
                    {#each r.jobs as j (j.id)}
                      {#if j.parts.length > 1}
                        <span
                          class="rp-tie"
                          style="left:{at(j.start)}%;width:{at(j.end) -
                            at(j.start)}%;background:{WORK[j.work].colour}"
                        ></span>
                      {/if}
                      {#each j.parts.length > 1 ? j.parts : [j] as part}
                        <button
                          class="rp-block"
                          class:on={frontJobs.includes(j.id)}
                          style="left:{at(part.start)}%;width:max(5px,{at(
                            part.end,
                          ) - at(part.start)}%);background:{WORK[j.work]
                            .colour}"
                          title="{j.work}, {when(j)}{inParts(j)}"
                          on:click={() => pickJob(j)}
                        ></button>
                      {/each}
                    {/each}
                  </div>
                </div>
              {/each}
              {#if agReady && threads.length}
                <div class="rp-row rp-agrow">
                  <span class="rp-rowname">Agw plans</span>
                  <div class="rp-lane">
                    {#each threads as t (t.id)}
                      {@const p = t.plans[0]}
                      {#if p && p.from !== null && p.from >= axis.from && p.from <= axis.to}
                        <button
                          class="rp-pin"
                          class:lone={!par.jobOfThread.has(t.id)}
                          class:on={frontThreads.includes(t)}
                          style="left:{at(p.from)}%"
                          title="{JOB_KINDS[p.kind].label}: {p.name}, {dmy(
                            p.from,
                          )}"
                          on:click={() => pickThread(t)}
                        ></button>
                      {/if}
                    {/each}
                  </div>
                </div>
                <div class="rp-row">
                  <span class="rp-rowname">Agw actuals</span>
                  <div class="rp-lane">
                    {#each threads as t (t.id)}
                      {#each t.actuals as a (a.id)}
                        {#if a.from !== null && a.from >= axis.from && a.from <= axis.to}
                          <button
                            class="rp-pin done"
                            class:lone={!par.jobOfThread.has(t.id)}
                            class:on={frontThreads.includes(t)}
                            style="left:{at(a.from)}%"
                            title="Actual: {a.name}, {dmy(a.from)}"
                            on:click={() => pickThread(t)}
                          ></button>
                        {/if}
                      {/each}
                    {/each}
                  </div>
                </div>
              {/if}
              <div class="rp-row">
                <span class="rp-rowname"></span>
                <div class="rp-months">
                  {#each axis.months as m}
                    <span style="left:{m.at * 100}%">{m.label}</span>
                  {/each}
                </div>
              </div>
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <aside class="rp-rail">
      {#if !field}
        <div class="card-x">
          <h2 class="h2-x mb-1">Field replay</h2>
          <p class="muted text-sm">
            Click a field to see every job done in it and play the work back.
          </p>
        </div>
      {:else if error}
        <div class="card-x">
          <p class="text-sm text-error">Could not load this field: {error}</p>
        </div>
      {:else if loading}
        <div class="card-x muted text-sm">Loading…</div>
      {:else if !passes.length}
        <div class="card-x">
          <h2 class="h2-x mb-1">{field.name}</h2>
          <p class="muted text-sm">
            No trails went into this field in this period.
          </p>
        </div>
      {:else}
        {#if replaying}
          <div class="card-x rp-now">
            <p class="label-x">Working now</p>
            {#if !working.length}
              <p class="muted text-sm">Nobody in the field</p>
            {/if}
            {#each working as w (w.passId)}
              {@const p = byId.get(w.passId)}
              {#if p}
                <div class="rp-worker">
                  <span class="rp-dot" style="background:{drawColour(p.colour)}"
                  ></span>
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-semibold">
                      {p.operator ?? "Driver not recorded"}
                    </p>
                    <p class="muted truncate text-xs">
                      {machineFor(p.art).label} · {p.work} · {num(p.width, 0)} m
                    </p>
                  </div>
                  <span class="rp-kmh"><b>{w.speed}</b> km/h</span>
                </div>
              {/if}
            {/each}
          </div>
        {/if}

        <div class="card-x">
          <div class="flex items-baseline justify-between gap-2">
            <h2 class="h2-x">{field.name}</h2>
            <span class="muted text-xs">
              {jobs.length} job{jobs.length === 1 ? "" : "s"} · {num(
                totalHa,
                0,
              )}
              ha worked
            </span>
          </div>
          <p class="muted mt-1 text-xs">
            {#if !links}
              Checking Agworld…
            {:else if !link}
              No Agworld field lines up with this one.
            {:else if agLoading}
              Reading Agworld's plans and actuals…
            {:else if agError}
              Agworld: {agError}
            {:else}
              Agworld: {par.counts.recorded} recorded · {par.counts.planned}
              planned only · {par.counts.missing} not there
              {#if agworldOnly.length}· {agworldOnly.length} with no trail{/if}
              {#if agPartial}· list cut short{/if}
            {/if}
          </p>

          <div class="rp-filters">
            {#if operations.length > 1}
              <select
                class="select select-bordered select-xs"
                aria-label="Operation"
                bind:value={operationId}
              >
                <option value="">All operations</option>
                {#each operations as o (o.id)}
                  <option value={o.id}>{o.name}</option>
                {/each}
              </select>
            {/if}
            {#if people.length > 1}
              <select
                class="select select-bordered select-xs"
                aria-label="Driver"
                bind:value={person}
              >
                <option value="">Everyone</option>
                {#each people as name (name)}
                  <option value={name}>{name}</option>
                {/each}
              </select>
            {/if}
          </div>
          {#if works.length > 1}
            <div class="rp-chips">
              {#each works as w (w)}
                <button
                  class="rp-chip"
                  class:on={workOn.has(w)}
                  on:click={() => toggleWork(w)}
                >
                  <i style="background:{WORK[w].colour}"></i>{w}
                </button>
              {/each}
            </div>
          {/if}
        </div>

        <div class="card-x rp-jobs">
          {#if !jobs.length}
            <p class="muted text-sm">Nothing matches these filters.</p>
          {:else if clock}
            <button class="rp-allrow" on:click={openAll}>
              <Icon icon="solar:document-text-bold" width="14" height="14" />
              All jobs at a glance
              <span>›</span>
            </button>
          {/if}
          {#each jobs as j (j.id)}
            {@const open = j.id === pickedJob}
            {@const pj = agReady ? parFor(j, par, fullOf) : null}
            {@const top = pj?.threads[0]?.thread}
            <div class="rp-job" class:on={frontJobs.includes(j.id)}>
              <button class="rp-jobmain" on:click={() => pickJob(j)}>
                <i style="background:{WORK[j.work].colour}"></i>
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-semibold">
                    {j.work}
                    {#if j.guessed}<span class="tag soon">guess</span>{/if}
                  </span>
                  <span class="muted block truncate text-xs">
                    {when(j)}{inParts(j)} · {j.people.join(", ")}
                  </span>
                  <span class="faint block truncate text-xs">
                    {machines(j)} · {num(j.areaHa, 0)} ha · {hours(j.seconds)}
                  </span>
                  <span class="faint block truncate text-xs">
                    Operation: {opsOf(j)}
                  </span>
                  {#if pj && pj.verdict !== "aside"}
                    <span class="mt-1 block truncate text-xs">
                      {#if pj.verdict === "recorded" && top}
                        <span class="tag ok">Agworld actual</span>
                        <span class="muted"
                          >{top.title}{pj.threads[0].gap >= 1.5
                            ? ` · ${Math.round(pj.threads[0].gap)} days apart`
                            : ""}</span
                        >
                      {:else if pj.verdict === "planned" && top}
                        <span class="tag soon">Planned only</span>
                        <span class="muted">{top.title}</span>
                      {:else}
                        <span class="tag no">Not in Agworld</span>
                      {/if}
                    </span>
                  {/if}
                </span>
              </button>
              <button
                class="rp-jobplay"
                on:click={() => openReport(j.id)}
                aria-label="Work report"
                title="Work report"
              >
                <Icon icon="solar:document-text-bold" width="14" height="14" />
              </button>
              <button
                class="rp-jobplay"
                on:click={() => playJob(j)}
                aria-label="Replay from this job"
              >
                <Icon icon="solar:play-bold" width="14" height="14" />
              </button>
            </div>
            {#if open && !replaying && pj?.threads.length}
              <div class="rp-passes rp-ag">
                {#each pj.threads as x (x.thread.id)}
                  {#each [...x.thread.plans, ...x.thread.actuals] as a (a.id)}
                    <div class="rp-pass">
                      <span
                        class="rp-pin still"
                        class:done={a.kind === "actual"}
                      ></span>
                      <span class="min-w-0 flex-1">
                        <span class="block truncate text-xs font-semibold">
                          {JOB_KINDS[a.kind].label} · {a.name}
                        </span>
                        <span class="faint block truncate text-xs">
                          {a.from ? dmy(a.from) : "no date"} · {statusOf(a)}
                          {#if a.kind === "actual"}
                            · {x.gap < 0.5
                              ? "same days as the trails"
                              : `${Math.round(x.gap)} day${Math.round(x.gap) === 1 ? "" : "s"} from the trails`}
                          {/if}
                        </span>
                      </span>
                    </div>
                  {/each}
                {/each}
              </div>
            {/if}
            {#if open && !replaying}
              <div class="rp-passes">
                {#each drawnPasses(j) as p (p.id)}
                  <div class="rp-pass">
                    <span
                      class="rp-dot"
                      style="background:{drawColour(p.colour)}"
                    ></span>
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-xs font-semibold">
                        {p.operator ?? "Driver not recorded"} · {machineFor(
                          p.art,
                        ).label}
                      </span>
                      <span class="faint block truncate text-xs">
                        {#if p.work === "Carting" && j.work !== "Carting"}
                          {dm(p.start)}
                          {hm(p.start)} · carting alongside · {p.operation}
                        {:else}
                          {dm(p.start)}
                          {hm(p.start)} · {num(p.width, 0)} m · {num(
                            p.areaHa,
                            1,
                          )}
                          ha · {p.operation}
                        {/if}
                      </span>
                      {#if p.guessed}
                        <span class="faint block truncate text-xs">{p.why}</span
                        >
                      {/if}
                    </span>
                  </div>
                {/each}
              </div>
            {/if}
          {/each}
        </div>

        {#if agReady && agworldOnly.length}
          <div class="card-x rp-jobs">
            <p class="label-x px-2 pt-1">In Agworld, no trail here</p>
            {#each agworldOnly as t (t.id)}
              {@const a = leadOf(t)}
              <button
                class="rp-jobmain w-full"
                class:rp-picked={t.id === pickedThread}
                on:click={() => pickThread(t)}
              >
                <span class="rp-pin still" class:done={t.done}></span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-semibold">
                    {t.title}
                  </span>
                  <span class="muted block truncate text-xs">
                    {JOB_KINDS[a.kind].label} · {t.from
                      ? dmy(t.from)
                      : "no date"} · {statusOf(a)}
                  </span>
                </span>
              </button>
            {/each}
          </div>
        {/if}

        <div class="card-x">
          <p class="muted text-xs">
            {hidden} of {passes.length} trail{passes.length === 1 ? "" : "s"} left
            out as not work in this field. Tap to bring a kind back.
          </p>
          <div class="rp-chips">
            {#each RULES as r (r.id)}
              {#if counts[r.id]}
                <button
                  class="rp-chip"
                  class:on={!rulesOn.has(r.id)}
                  title={r.meaning}
                  on:click={() => toggleRule(r.id)}
                >
                  {r.label} · {counts[r.id]}
                </button>
              {/if}
            {/each}
          </div>
        </div>
      {/if}
    </aside>
  </div>
{/if}

<svelte:window
  on:keydown={(e) => {
    if (e.key !== "Escape") return
    if (sheet) closeSheet()
    else closeReport()
  }}
/>

{#if field && (allOpen || (report && reportJob))}
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
  <div class="rp-veil" on:click|self={closeReport}>
    <div
      class="rp-sheet rp-report"
      class:rp-wide={allOpen}
      role="dialog"
      aria-modal="true"
      aria-label={allOpen ? "All jobs" : "Work report"}
    >
      <div class="rp-sheet-h">
        <Icon icon="solar:document-text-bold-duotone" width="22" height="22" />
        {#if !allOpen}
          <button class="rp-allbtn" on:click={openAll}>‹ All</button>
        {/if}
        <select
          class="select select-bordered select-sm min-w-0 flex-1"
          aria-label="Which job"
          value={allOpen ? "" : reportId}
          on:change={(e) =>
            e.currentTarget.value
              ? openReport(e.currentTarget.value)
              : openAll()}
        >
          <option value="">All jobs · {jobs.length}</option>
          {#each jobs as j (j.id)}
            <option value={j.id}>{j.work} · {when(j)}{inParts(j)}</option>
          {/each}
        </select>
        <button class="rp-shut" aria-label="Close" on:click={closeReport}>
          ✕
        </button>
      </div>
      {#if allOpen}
        <div class="rp-sheet-b rp-fill">
          <JobsOverview
            items={overview}
            current={ovItem?.id ?? null}
            {field}
            sides={ovSides}
            agworldNote={ovNote}
            title={ovTitle}
            inputs={ovInputs}
            crop={ovCrop}
            on:show={(e) => (ovId = e.detail)}
            on:report={(e) => openReport(e.detail)}
          />
        </div>
      {:else if report && reportJob}
        {#if reportRecords.length}
          <div class="rp-tabs" role="tablist" aria-label="Report">
            {#each reportRecords as r (r.id)}
              <button
                class="rp-tab"
                role="tab"
                aria-selected={reportTab === r.id}
                class:on={reportTab === r.id}
                use:inView={reportTab === r.id}
                on:click={() => (reportTab = r.id)}
              >
                <b class:act={r.kind === "actual"}>{JOB_KINDS[r.kind].label}</b>
                <span>{r.name}</span>
                <small>{r.from ? dmy(r.from) : "no date"} · {statusOf(r)}</small
                >
              </button>
            {/each}
            <button
              class="rp-tab"
              role="tab"
              aria-selected={reportTab === "agskan"}
              class:on={reportTab === "agskan"}
              use:inView={reportTab === "agskan"}
              on:click={() => (reportTab = "agskan")}
            >
              <b class="ours">AgSKAN</b>
              <span>{reportJob.work}{inParts(reportJob)}</span>
              <small>{when(reportJob)} · {num(reportJob.areaHa, 0)} ha</small>
            </button>
            <button
              class="rp-tab"
              role="tab"
              aria-selected={reportTab === "diff"}
              class:on={reportTab === "diff"}
              use:inView={reportTab === "diff"}
              on:click={() => (reportTab = "diff")}
            >
              <b class="diff">Differences</b>
              <span>Side by side</span>
              <small>
                {[
                  reportThread?.plans.length ? "Plan" : "",
                  reportThread?.actuals.length ? "Actual" : "",
                  "AgSKAN",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </button>
          </div>
        {/if}
        {#key reportTab}
          <div class="rp-sheet-b">
            {#if reportTab === "agskan" || reportTab === "diff"}
              {#key report.id}
                <WorkReport
                  {report}
                  view={reportTab === "diff" ? "diff" : "report"}
                  fieldName={field.name}
                  crop={reportCrop}
                  clip={reportClip}
                  picture={reportPic}
                  verdict={reportPar?.verdict ?? null}
                  plan={reportPlan}
                  actuals={reportThread?.actuals ?? []}
                  {detail}
                  partPictures={reportParts}
                  unlinked={!!links && !link}
                  weatherState={reportWx}
                />
              {/key}
            {:else}
              <JobSheet
                {account}
                id={reportTab}
                compact
                on:open={(e) => (reportTab = e.detail)}
              />
            {/if}
          </div>
        {/key}
      {/if}
    </div>
  </div>
{/if}

{#if sheet}
  <!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
  <div class="rp-veil" on:click|self={closeSheet}>
    <div
      class="rp-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Agworld record"
    >
      <div class="rp-sheet-h">
        {#if sheet.colour}<i style="background:{sheet.colour}"></i>{/if}
        <div class="min-w-0 flex-1">
          <b>{sheet.head}</b>
          <p class="muted truncate text-xs">{sheet.sub}</p>
        </div>
        <button
          class="btn btn-circle btn-ghost btn-sm"
          aria-label="Close"
          on:click={closeSheet}
        >
          <Icon icon="solar:close-circle-bold" width="22" height="22" />
        </button>
      </div>
      {#if sheet.records.length > 1}
        <div class="rp-tabs">
          {#each sheet.records as r (r.id)}
            <button
              class="rp-tab"
              class:on={r.id === sheetId}
              on:click={() => (sheetId = r.id)}
            >
              <b class:act={r.kind === "actual"}>{JOB_KINDS[r.kind].label}</b>
              <span>{r.name}</span>
              <small>{r.from ? dmy(r.from) : "no date"} · {statusOf(r)}</small>
            </button>
          {/each}
        </div>
      {/if}
      <div class="rp-sheet-b">
        <JobSheet
          {account}
          id={sheetId}
          compact
          on:open={(e) => (sheetId = e.detail)}
        />
      </div>
    </div>
  </div>
{/if}

<style>
  .rp-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }
  .rp-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: 12px;
    height: calc(100vh - 250px);
    min-height: 540px;
  }
  .rp-stage {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    min-height: 0;
  }
  .rp-map {
    flex: 1;
    min-height: 0;
  }
  /* Playback and the year's work, in one piece under the map. */
  .rp-dock {
    flex: none;
    padding: 8px 12px 6px;
    border: 1px solid oklch(var(--b3));
    border-radius: 12px;
    background: oklch(var(--b2));
    color: oklch(var(--contrast-content));
  }
  .rp-ctl {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .rp-rail {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    overflow-y: auto;
  }
  @media (max-width: 900px) {
    .rp-grid {
      grid-template-columns: minmax(0, 1fr);
      height: auto;
    }
    .rp-map {
      flex: none;
      height: 56vh;
      min-height: 340px;
    }
    .rp-rail {
      overflow: visible;
    }
  }

  .rp-hint {
    position: absolute;
    top: 12px;
    left: 12px;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    color: #fff;
    background: rgb(15 23 20 / 0.8);
  }
  .rp-cards {
    position: absolute;
    top: 10px;
    left: 10px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: min(340px, calc(100% - 70px));
    pointer-events: none;
  }
  .rp-info {
    padding: 8px 11px;
    border-radius: 12px;
    font-size: 12px;
    line-height: 1.35;
    color: #fff;
    background: rgb(15 23 20 / 0.86);
    backdrop-filter: blur(6px);
  }
  .rp-info.rp-opens {
    pointer-events: auto;
    cursor: pointer;
    transition: box-shadow 0.15s;
  }
  .rp-info.rp-opens:hover,
  .rp-info.rp-opens:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px rgb(255 255 255 / 0.55);
  }
  .rp-more {
    float: right;
    letter-spacing: 0;
    text-transform: none;
    opacity: 0.9;
  }

  .rp-veil {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    background: rgb(0 0 0 / 0.6);
  }
  .rp-sheet {
    display: flex;
    flex-direction: column;
    width: min(820px, 100%);
    max-height: min(88vh, 920px);
    border: 1px solid oklch(var(--b3));
    border-radius: 16px;
    background: oklch(var(--b2));
    color: oklch(var(--contrast-content));
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.5);
    overflow: hidden;
  }
  .rp-sheet-h {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    padding: 12px 12px 12px 16px;
    border-bottom: 1px solid oklch(var(--b3));
  }
  .rp-sheet-h i {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 3px;
  }
  .rp-tabs {
    display: flex;
    flex: none;
    gap: 6px;
    padding: 10px 16px 0;
    overflow-x: auto;
  }
  .rp-tab {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: flex-start;
    max-width: 240px;
    padding: 6px 10px;
    border: 1px solid oklch(var(--b3));
    border-radius: 10px;
    font-size: 12px;
    line-height: 1.3;
    text-align: left;
  }
  .rp-tab.on {
    border-color: oklch(var(--contrast-content) / 0.7);
    background: oklch(var(--b3) / 0.6);
  }
  .rp-tab b {
    color: #60a5fa;
  }
  .rp-tab b.act {
    color: #22c55e;
  }
  .rp-tab b.ours {
    color: oklch(var(--contrast-content));
  }
  .rp-tab b.diff {
    color: #fbbf24;
  }
  .rp-tab span {
    flex: none;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
  }
  .rp-tab small {
    opacity: 0.6;
  }
  .rp-sheet-b {
    padding: 14px 16px 18px;
    overflow-y: auto;
  }
  @media (max-width: 640px) {
    .rp-veil {
      align-items: flex-end;
      padding: 0;
    }
    .rp-sheet {
      width: 100%;
      max-height: 92vh;
      border-radius: 16px 16px 0 0;
      padding-bottom: env(safe-area-inset-bottom);
    }
  }

  .rp-info-h {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
  }
  .rp-info-h i {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }
  .rp-info-h span {
    margin-left: auto;
    padding-left: 8px;
    font-size: 11px;
    opacity: 0.7;
    white-space: nowrap;
  }
  .rp-info-l {
    opacity: 0.85;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .rp-info-l b {
    color: #93c5fd;
  }
  .rp-info-l b.act {
    color: #4ade80;
  }
  .rp-info-line {
    padding-left: 10px;
    opacity: 0.65;
  }
  .rp-info-ag {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid rgb(255 255 255 / 0.18);
  }
  .rp-info-k {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    opacity: 0.6;
  }

  .rp-crops {
    position: absolute;
    top: 10px;
    right: 50px;
    display: flex;
    gap: 6px;
    pointer-events: none;
  }
  .rp-crop {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 58px;
    height: 58px;
    border-radius: 999px;
    border: 2px solid rgb(255 255 255 / 0.9);
    color: #15261c;
    line-height: 1.1;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.45);
    pointer-events: auto;
    transition:
      opacity 0.3s,
      transform 0.3s;
  }
  .rp-crop b {
    max-width: 52px;
    overflow: hidden;
    font-size: 11px;
    white-space: nowrap;
  }
  .rp-crop span {
    font-size: 10px;
    font-weight: 600;
    opacity: 0.75;
  }
  .rp-crop.dim {
    opacity: 0.4;
    transform: scale(0.82);
  }
  .rp-crop.now {
    border-color: #f7db5c;
  }
  @media (max-width: 520px) {
    .rp-crops {
      top: 80px;
      right: 8px;
      flex-direction: column;
    }
    .rp-crop {
      width: 50px;
      height: 50px;
    }
  }

  .rp-agrow {
    margin-top: 5px;
  }
  .rp-pin {
    position: absolute;
    top: 1px;
    width: 10px;
    height: 10px;
    margin-left: -5px;
    border-radius: 999px;
    border: 2px solid #3b82f6;
    background: oklch(var(--b2));
  }
  .rp-pin.done {
    border-color: #16a34a;
    background: #16a34a;
  }
  .rp-pin.lone {
    opacity: 0.45;
  }
  .rp-pin.on {
    opacity: 1;
    outline: 2px solid oklch(var(--contrast-content));
    outline-offset: 1px;
    z-index: 1;
  }
  .rp-pin.still {
    position: static;
    flex: none;
    margin: 4px 1px 0;
  }
  .rp-ag {
    border-left-color: #16a34a;
  }
  .rp-picked {
    border-radius: 9px;
    background: oklch(var(--b3) / 0.7);
  }

  .rp-go {
    flex: none;
    display: grid;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 999px;
    color: #15261c;
    background: #f7db5c;
  }
  .rp-lead {
    flex: none;
    font-size: 13px;
    font-weight: 600;
  }
  .rp-lead span {
    margin-left: 6px;
    font-weight: 400;
    opacity: 0.55;
  }
  .rp-track {
    position: relative;
    flex: 1;
    min-width: 60px;
  }
  .rp-track input {
    display: block;
    width: 100%;
    height: 22px;
    accent-color: #f7db5c;
    cursor: grab;
    touch-action: none;
  }
  .rp-track input:active {
    cursor: grabbing;
  }
  .rp-strip {
    position: relative;
    height: 5px;
    margin: 0 8px 3px;
    border-radius: 3px;
    background: oklch(var(--b3));
    overflow: hidden;
  }
  .rp-strip span {
    position: absolute;
    top: 0;
    bottom: 0;
    opacity: 0.9;
  }
  .rp-when {
    flex: none;
    display: flex;
    flex-direction: column;
    font-size: 13px;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    min-width: 92px;
  }
  .rp-when span {
    font-size: 12px;
    opacity: 0.6;
  }
  .rp-rate {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
    font-size: 12px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .rp-rate span {
    min-width: 34px;
    text-align: center;
  }
  .rp-rate button {
    width: 24px;
    height: 24px;
    border-radius: 999px;
    background: oklch(var(--b3));
  }
  .rp-rate button:disabled {
    opacity: 0.35;
  }
  .rp-x {
    flex: none;
    opacity: 0.75;
  }
  @media (max-width: 520px) {
    .rp-ctl {
      flex-wrap: wrap;
      gap: 6px 10px;
    }
    .rp-track {
      order: 5;
      flex-basis: 100%;
    }
    .rp-lead span {
      display: none;
    }
    .rp-rate {
      margin-left: auto;
    }
  }

  /* Weather and the report link on a card. */
  .rp-info-wx {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 22px;
    opacity: 0.95;
  }
  .rp-sky {
    display: inline-flex;
  }
  .rp-sky :global(svg) {
    width: 22px;
    height: 22px;
  }
  .rp-rep {
    margin-left: auto;
    padding: 1px 8px;
    border: 1px solid rgb(255 255 255 / 0.35);
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    pointer-events: auto;
  }
  .rp-rep:hover {
    background: rgb(255 255 255 / 0.15);
  }

  /* The pile of reports on the map, and the picture that flies into it. */
  .rp-stack {
    position: absolute;
    top: 78px;
    right: 10px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    width: 58px;
    padding: 7px 4px 5px;
    border-radius: 12px;
    font-size: 10px;
    line-height: 1.1;
    color: #fff;
    background: rgb(15 23 20 / 0.86);
    backdrop-filter: blur(6px);
  }
  .rp-stack.empty {
    opacity: 0.6;
  }
  .rp-stack:not(.empty):hover {
    box-shadow: 0 0 0 2px rgb(255 255 255 / 0.55);
  }
  .rp-page {
    position: relative;
    display: grid;
    place-items: center;
    width: 34px;
    height: 42px;
    border-radius: 3px;
    color: #334155;
    background: #f8fafc;
    box-shadow:
      2px 2px 0 rgb(255 255 255 / 0.4),
      4px 4px 0 rgb(255 255 255 / 0.2);
    overflow: hidden;
  }
  .rp-page img {
    width: 100%;
    height: 34px;
    align-self: start;
    object-fit: cover;
  }
  .rp-page::after {
    content: "";
    position: absolute;
    left: 5px;
    right: 9px;
    bottom: 3px;
    height: 2px;
    border-radius: 1px;
    background: #94a3b8;
  }
  .rp-stack.bump .rp-page {
    animation: rp-bump 0.45s ease-out;
  }
  .rp-stack-t b {
    display: block;
    font-size: 15px;
  }
  @keyframes rp-bump {
    40% {
      transform: scale(1.3) rotate(-5deg);
    }
  }
  .rp-fx {
    position: absolute;
    z-index: 5;
    border: 3px solid #fff;
    border-radius: 10px;
    box-shadow: 0 12px 44px rgb(0 0 0 / 0.65);
    overflow: hidden;
    pointer-events: none;
    transition:
      transform 0.7s cubic-bezier(0.5, 0, 0.2, 1),
      opacity 0.7s ease-in;
  }
  .rp-fx.fly {
    transform: translate(var(--dx), var(--dy)) scale(var(--k));
    opacity: 0.5;
  }
  .rp-fx img {
    display: block;
    width: 100%;
    height: 100%;
  }
  .rp-fx::after {
    content: "";
    position: absolute;
    inset: 0;
    background: #fff;
    animation: rp-flash 0.5s ease-out forwards;
  }
  @keyframes rp-flash {
    from {
      opacity: 0.9;
    }
    to {
      opacity: 0;
    }
  }
  .rp-report {
    width: min(1080px, 100%);
    max-height: min(92vh, 1040px);
  }
  /* Every job on one picture: most of the screen, with the page still
     showing round it to tap out. */
  .rp-wide {
    width: min(1680px, 97%);
    height: min(93vh, 1100px);
    max-height: none;
  }
  .rp-shut {
    display: grid;
    flex: none;
    place-items: center;
    width: 34px;
    height: 34px;
    border: 1px solid oklch(var(--b3));
    border-radius: 999px;
    font-size: 15px;
    line-height: 1;
  }
  .rp-shut:hover {
    background: oklch(var(--b3) / 0.6);
  }
  .rp-fill {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }
  @media (max-width: 820px) {
    .rp-fill {
      display: block;
      overflow-y: auto;
    }
  }
  @media (max-width: 640px) {
    .rp-wide {
      width: 100%;
      height: 92vh;
      max-height: 92vh;
    }
  }
  .rp-allbtn {
    flex: none;
    padding: 5px 11px;
    border: 1px solid oklch(var(--b3));
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
  }
  .rp-allbtn:hover,
  .rp-allrow:hover {
    background: oklch(var(--b3) / 0.6);
  }
  .rp-allrow {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    margin-bottom: 4px;
    padding: 8px 10px;
    border: 1px solid oklch(var(--b3));
    border-radius: 9px;
    font-size: 13px;
    font-weight: 600;
    text-align: left;
  }
  .rp-allrow span {
    margin-left: auto;
    opacity: 0.6;
  }
  @media (max-width: 520px) {
    .rp-stack {
      top: auto;
      right: 8px;
      bottom: 8px;
    }
  }

  .rp-now {
    border-color: #f7db5c;
  }
  .rp-worker,
  .rp-pass {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 0;
  }
  .rp-dot {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 999px;
    border: 1px solid rgb(0 0 0 / 0.25);
  }
  .rp-kmh {
    flex: none;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    color: oklch(var(--contrast-content) / 0.6);
  }
  .rp-kmh b {
    font-size: 17px;
    color: oklch(var(--contrast-content));
  }

  .rp-year {
    position: relative;
    margin: 8px 0 0;
    user-select: none;
    touch-action: pan-y;
  }
  /* The part of the strip that is the time axis: beside the row names and
     above the month letters. The line lives here. */
  .rp-zone {
    position: absolute;
    left: 76px;
    right: 0;
    top: 0;
    bottom: 18px;
    pointer-events: none;
    z-index: 2;
  }
  .rp-row {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 18px;
  }
  .rp-rowname {
    flex: none;
    width: 68px;
    font-size: 11px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: oklch(var(--contrast-content) / 0.6);
  }
  .rp-lane,
  .rp-months {
    position: relative;
    flex: 1;
    height: 12px;
  }
  .rp-lane {
    border-radius: 3px;
    background: oklch(var(--b3) / 0.6);
    cursor: ew-resize;
  }
  .rp-block {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 3px;
  }
  .rp-tie {
    position: absolute;
    top: 50%;
    height: 2px;
    margin-top: -1px;
    opacity: 0.55;
    pointer-events: none;
  }
  .rp-block.on {
    outline: 2px solid oklch(var(--contrast-content));
    outline-offset: 1px;
    z-index: 1;
  }
  .rp-nowline {
    position: absolute;
    top: -4px;
    bottom: -2px;
    width: 2px;
    margin-left: -1px;
    background: oklch(var(--contrast-content));
  }
  .rp-nowline::before {
    content: "";
    position: absolute;
    top: -5px;
    left: -4px;
    width: 10px;
    height: 10px;
    border-radius: 999px;
    background: #f7db5c;
    border: 2px solid oklch(var(--contrast-content));
  }
  .rp-nowline.held::before {
    transform: scale(1.3);
  }
  .rp-months span {
    position: absolute;
    top: 0;
    font-size: 10px;
    color: oklch(var(--contrast-content) / 0.45);
  }

  .rp-filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }
  .rp-filters select {
    flex: 1;
    min-width: 120px;
  }
  .rp-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }
  .rp-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    border: 1px solid oklch(var(--b3));
    color: oklch(var(--contrast-content) / 0.7);
  }
  .rp-chip i,
  .rp-jobmain i {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 2px;
  }
  .rp-chip.on {
    border-color: oklch(var(--contrast-content) / 0.7);
    background: oklch(var(--b3));
    color: oklch(var(--contrast-content));
  }

  .rp-jobs {
    padding: 6px;
  }
  .rp-job {
    display: flex;
    align-items: center;
    gap: 4px;
    border-radius: 9px;
  }
  .rp-job.on {
    background: oklch(var(--b3) / 0.7);
  }
  .rp-jobmain {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 8px;
    text-align: left;
  }
  .rp-jobmain i {
    margin-top: 5px;
  }
  .rp-jobplay {
    flex: none;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    margin-right: 6px;
    border-radius: 999px;
    background: oklch(var(--b3));
  }
  .rp-passes {
    margin: 0 8px 6px 26px;
    padding-left: 10px;
    border-left: 2px solid oklch(var(--b3));
  }
</style>
