<script lang="ts">
  // Field replay: click a field, see every job done in it, and play the work
  // back with the machines that did it. Built from AgSKAN's own trails, so it
  // goes back as far as the farm has been recording. Read-only.
  import { tick } from "svelte"
  import Icon from "@iconify/svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import {
    loadAgskanFields,
    loadFieldTrails,
    type AgskanField,
  } from "$lib/agworld/agskan"
  import {
    filterPasses,
    ruleCounts,
    RULES,
    tagFor,
    toJobs,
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
  import { num } from "$lib/agworld/format"
  import { machineFor } from "$lib/components/mapnext/machines"
  import { drawColour } from "$lib/components/mapnext/palette"
  import ReplayMap from "./ReplayMap.svelte"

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
  let currentJob: string | null = null
  let pickedJob: string | null = null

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
  $: jobs = toJobs(shown)
  $: jobOf = new Map(
    jobs.flatMap((j) => j.passes.map((p) => [p.id, j.id] as const)),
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

  // Anything that changes what is on the map puts the replay away.
  $: if (shown) stop()
  function stop() {
    replaying = false
    playing = false
    cursor = 0
    working = []
    currentJob = null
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

  async function play(from?: number) {
    if (!clock) return
    if (!replaying) {
      replaying = true
      rate = fitRate()
      await tick()
    }
    if (from !== undefined) map.seek(from)
    else if (cursor >= clock.total - 1) map.seek(0)
    playing = true
  }

  function playJob(job: FieldJob) {
    if (!clock) return
    pickedJob = job.id
    const first = Math.min(...job.passes.map((p) => p.points[0].t))
    play(clockTime(clock, first))
  }

  function pickJob(job: FieldJob) {
    if (replaying) return playJob(job)
    pickedJob = pickedJob === job.id ? null : job.id
  }

  function scrub(e: Event) {
    if (!clock) return
    const v = Number((e.currentTarget as HTMLInputElement).value)
    map.seek((v / 1000) * clock.total)
  }

  function step(by: number) {
    const i = RATES.indexOf(rate) + by
    if (i >= 0 && i < RATES.length) rate = RATES[i]
  }

  function onTick(e: CustomEvent) {
    cursor = e.detail.cursor
    real = e.detail.real
    working = e.detail.working
    currentJob = e.detail.jobId
  }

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
        focusJob={pickedJob}
        on:pick={(e) => pickField(e.detail)}
        on:tick={onTick}
        on:done={() => (playing = false)}
      >
        {#if !field}
          <div class="rp-hint">Click a field</div>
        {:else if loading}
          <div class="rp-hint">
            <span class="loading loading-spinner loading-xs"></span> Finding the
            work in {field.name}
          </div>
        {/if}

        {#if clock && !loading}
          <div class="rp-play">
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
                  value={Math.round((cursor / clock.total) * 1000)}
                  on:input={scrub}
                  aria-label="Replay position"
                />
              </div>
              <div class="rp-when">
                <b>{real ? dmy(real) : ""}</b>
                <span>{real ? hm(real) : ""}</span>
              </div>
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
            {:else}
              <span class="rp-lead">
                Replay {jobs.length} job{jobs.length === 1 ? "" : "s"}
              </span>
            {/if}
          </div>
        {/if}
      </ReplayMap>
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

          {#if axis && rows.length}
            <div class="rp-year">
              {#each rows as r (r.work)}
                <div class="rp-row">
                  <span class="rp-rowname">{r.work}</span>
                  <div class="rp-lane">
                    {#each r.jobs as j (j.id)}
                      <button
                        class="rp-block"
                        class:on={j.id === (replaying ? currentJob : pickedJob)}
                        style="left:{at(j.start)}%;width:max(5px,{at(j.end) -
                          at(j.start)}%);background:{WORK[j.work].colour}"
                        title="{j.work}, {when(j)}"
                        on:click={() => pickJob(j)}
                      ></button>
                    {/each}
                    {#if replaying && real}
                      <span class="rp-nowline" style="left:{at(real)}%"></span>
                    {/if}
                  </div>
                </div>
              {/each}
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
          {/if}
          {#each jobs as j (j.id)}
            {@const open = j.id === pickedJob}
            <div
              class="rp-job"
              class:on={j.id === (replaying ? currentJob : pickedJob)}
            >
              <button class="rp-jobmain" on:click={() => pickJob(j)}>
                <i style="background:{WORK[j.work].colour}"></i>
                <span class="min-w-0 flex-1">
                  <span class="block text-sm font-semibold">
                    {j.work}
                    {#if j.guessed}<span class="tag soon">guess</span>{/if}
                  </span>
                  <span class="muted block truncate text-xs">
                    {when(j)} · {j.people.join(", ")}
                  </span>
                  <span class="faint block truncate text-xs">
                    {machines(j)} · {num(j.areaHa, 0)} ha · {hours(j.seconds)}
                  </span>
                </span>
              </button>
              <button
                class="rp-jobplay"
                on:click={() => playJob(j)}
                aria-label="Replay from this job"
              >
                <Icon icon="solar:play-bold" width="14" height="14" />
              </button>
            </div>
            {#if open && !replaying}
              <div class="rp-passes">
                {#each j.passes as p (p.id)}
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
                        {dm(p.start)}
                        {hm(p.start)} · {num(p.width, 0)} m · {num(p.areaHa, 1)}
                        ha · {p.operation}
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
  .rp-map {
    min-height: 0;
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
      height: 62vh;
      min-height: 380px;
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
  .rp-play {
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 10px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 14px;
    color: #fff;
    background: rgb(15 23 20 / 0.86);
    backdrop-filter: blur(6px);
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
    font-size: 13px;
    font-weight: 600;
  }
  .rp-track {
    position: relative;
    flex: 1;
    min-width: 60px;
  }
  .rp-track input {
    display: block;
    width: 100%;
    accent-color: #f7db5c;
  }
  .rp-strip {
    position: relative;
    height: 5px;
    margin: 0 8px 3px;
    border-radius: 3px;
    background: rgb(255 255 255 / 0.14);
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
    align-items: flex-end;
    font-size: 12px;
    line-height: 1.2;
    font-variant-numeric: tabular-nums;
    min-width: 86px;
  }
  .rp-when span {
    opacity: 0.7;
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
    background: rgb(255 255 255 / 0.14);
  }
  .rp-rate button:disabled {
    opacity: 0.35;
  }
  .rp-x {
    flex: none;
    opacity: 0.75;
  }
  @media (max-width: 520px) {
    .rp-play {
      flex-wrap: wrap;
      row-gap: 4px;
    }
    .rp-track {
      order: 5;
      flex-basis: 100%;
    }
    .rp-when {
      min-width: 0;
      margin-left: auto;
    }
    .rp-when span {
      display: none;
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
    margin: 10px 0 4px;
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
  }
  .rp-block {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 3px;
  }
  .rp-block.on {
    outline: 2px solid oklch(var(--contrast-content));
    outline-offset: 1px;
    z-index: 1;
  }
  .rp-nowline {
    position: absolute;
    top: -3px;
    bottom: -3px;
    width: 2px;
    background: oklch(var(--contrast-content));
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
