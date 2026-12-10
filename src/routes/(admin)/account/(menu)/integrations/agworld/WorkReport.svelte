<script lang="ts">
  // One job in one field as a report of the work done, built from AgSKAN's
  // trails. Every part can be switched off, so the page stays readable.
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import type { JobFull } from "$lib/agworld/jobs"
  import type { AgJob } from "$lib/agworld/parallels"
  import type { Verdict } from "$lib/agworld/parallels"
  import { compare, NONE, type InputState } from "$lib/agworld/differences"
  import { WORK } from "$lib/agworld/passes"
  import {
    inputAmount,
    inputRows,
    type Stage,
    type WorkReport,
  } from "$lib/agworld/workReport"
  import { compass, deltaTBand, type Hour } from "$lib/agworld/weather"
  import { fmtDuration, money, num, qty, scalar } from "$lib/agworld/format"
  import { machineFor } from "$lib/components/mapnext/machines"
  import { drawColour } from "$lib/components/mapnext/palette"
  import { forecastIcon, wmoDesc } from "$lib/utils/weather"

  export let report: WorkReport
  export let fieldName: string
  /** What is growing there that season, if Agworld says. */
  export let crop: string | null = null
  /** The map as it stood when the job finished. */
  export let clip: string | null = null
  /** The ground covered, drawn from the grid. */
  export let picture: string | null = null
  export let verdict: Verdict | null = null
  /** Agworld's records for this job, when there are any. */
  export let plan: AgJob | null = null
  /** Every actual recorded against it: a job done over days can have a few. */
  export let actuals: AgJob[] = []
  /** Agworld's records in full, by id: missing while one is being read. */
  export let detail: Record<string, JobFull | null> = {}
  /** For a job done in parts, a picture of each part's ground. */
  export let partPictures: string[] = []
  /** No Agworld field lines up with this one. */
  export let unlinked = false
  export let weatherState: "wait" | "ok" | "fail" = "wait"
  /** The report itself, or the plan, the actual and AgSKAN side by side. */
  export let view: "report" | "diff" = "report"

  const SECTIONS = [
    { id: "map", label: "Map" },
    { id: "parts", label: "Part by part" },
    { id: "crew", label: "Who worked" },
    { id: "inputs", label: "Inputs" },
    { id: "ground", label: "Ground covered" },
    { id: "overlap", label: "Overlap" },
    { id: "path", label: "Path" },
    { id: "weather", label: "Weather" },
    { id: "agworld", label: "For Agworld" },
  ] as const
  type SectionId = (typeof SECTIONS)[number]["id"]
  const KEY = "agskan.workReport.hidden"
  let on = new Set<SectionId>(SECTIONS.map((s) => s.id))

  onMount(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null")
      if (Array.isArray(saved))
        on = new Set(
          SECTIONS.map((s) => s.id).filter((s) => !saved.includes(s)),
        )
    } catch {
      // Keep everything on.
    }
  })
  function toggle(id: SectionId) {
    if (on.has(id)) on.delete(id)
    else on.add(id)
    on = new Set(on)
    try {
      localStorage.setItem(
        KEY,
        JSON.stringify(SECTIONS.map((s) => s.id).filter((s) => !on.has(s))),
      )
    } catch {
      // Not saved: it still works for now.
    }
  }

  const dmy = (t: number) =>
    new Date(t).toLocaleDateString("en-AU", {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
  const dm = (t: number) =>
    new Date(t).toLocaleDateString("en-AU", { day: "numeric", month: "short" })
  const hm = (t: number) =>
    new Date(t)
      .toLocaleTimeString("en-AU", { hour: "numeric", minute: "2-digit" })
      .replace(" ", "")
  const hour = (t: number) =>
    new Date(t)
      .toLocaleTimeString("en-AU", { hour: "numeric" })
      .replace(" ", "")
  const sameDay = (a: number, b: number) =>
    new Date(a).toDateString() === new Date(b).toDateString()
  const span = (a: number, b: number) =>
    sameDay(a, b)
      ? `${dm(a)}, ${hm(a)} to ${hm(b)}`
      : `${dm(a)} ${hm(a)} to ${dm(b)} ${hm(b)}`
  const pct = (share: number | null, digits = 0) =>
    share === null ? "–" : `${num(share * 100, digits)}%`
  const round = (n: number | null, digits = 0) =>
    n === null ? "–" : num(n, digits)

  $: colour = WORK[report.work].colour
  $: g = report.ground
  $: w = report.weather
  $: names = [...new Set(report.crew.map((c) => c.name))]
  $: machines = [
    ...new Set(
      report.crew.map((c) => `${machineFor(c.art).label} ${num(c.width, 0)} m`),
    ),
  ]
  $: rigs = new Set(report.crew.map((c) => c.id.split("|")[0])).size
  $: spraying = report.work === "Spraying"

  // The field as one bar: once over, twice over, missed, never worked.
  $: bar = g
    ? (() => {
        const never = g.neverHa ?? 0
        const once = g.coveredHa - g.overlapHa
        const missed = Math.max(0, g.fieldHa - g.coveredHa - never)
        const total = Math.max(g.fieldHa, 0.0001)
        return [
          { id: "once", label: "Covered once", ha: once },
          { id: "twice", label: "Gone over twice", ha: g.overlapHa },
          { id: "missed", label: "Missed", ha: missed },
          { id: "never", label: "Never worked", ha: never },
        ]
          .filter((p) => p.ha > 0.005)
          .map((p) => ({ ...p, share: p.ha / total }))
      })()
    : []

  const tempRange = (a: number | null, b: number | null) =>
    a === null || b === null
      ? "–"
      : Math.round(a) === Math.round(b)
        ? `${Math.round(a)}°`
        : `${Math.round(a)}–${Math.round(b)}°`
  $: weatherLine = w
    ? [
        tempRange(w.tempMin, w.tempMax),
        w.windAvg !== null
          ? `${w.windFrom} ${Math.round(w.windAvg)} km/h`.trim()
          : null,
        w.deltaTMin !== null
          ? `ΔT ${num(w.deltaTMin, 1)}–${num(w.deltaTMax, 1)}`
          : null,
        w.rain > 0.05 ? `${num(w.rain, 1)} mm rain` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : ""

  // Agworld's records for the job: its actuals, or failing those its plan.
  $: actual = actuals[0] ?? null
  $: sources = actuals.length ? actuals : plan ? [plan] : []
  $: reading = sources.some((a) => !(a.id in detail))
  $: fulls = sources.map((a) => detail[a.id]).filter((f): f is JobFull => !!f)

  // The plan, the actual and what the trails show, side by side.
  $: cmp = compare({
    report,
    plan,
    planFull: plan ? (detail[plan.id] ?? null) : null,
    actuals,
    actualFulls: actuals
      .map((a) => detail[a.id])
      .filter((x): x is JobFull => !!x),
    machines,
    weather: weatherLine,
  })
  const blank = (text: string) =>
    text === NONE || text === "–" || text === "Not on a plan"
  const INPUT_STATE: Record<InputState, string> = {
    same: "As planned",
    rate: "Rate changed",
    units: "Units differ",
    added: "Not in the plan",
    dropped: "Not recorded",
  }
  $: diffPriced = cmp.inputs.some((x) => x.plannedCost || x.recordedCost)

  // What went on: Agworld's products and rates, worked out over the ground
  // AgSKAN saw covered.
  $: inputs = inputRows(fulls)
  $: priced = inputs.some((l) => l.cost)
  $: inputsCost = inputs.reduce((n, l) => n + (l.cost ?? 0), 0)
  $: inputsFrom =
    actuals.length > 1
      ? `As recorded on ${actuals.length} Agworld actuals`
      : actual
        ? "As recorded on Agworld's actual"
        : plan
          ? "As planned in Agworld. No actual yet"
          : ""
  $: agArea = fulls.reduce((n, f) => n + (scalar(f.area) ?? 0), 0)

  // A job done in parts.
  const partWx = (st: Stage) =>
    st.weather
      ? [
          tempRange(st.weather.tempMin, st.weather.tempMax),
          st.weather.windAvg !== null
            ? `${st.weather.windFrom} ${Math.round(st.weather.windAvg)} km/h`.trim()
            : null,
          st.weather.rain > 0.05 ? `${num(st.weather.rain, 1)} mm` : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : ""
  $: partDays = report.stages.length
    ? Math.round(
        (new Date(report.end).setHours(0, 0, 0, 0) -
          new Date(report.start).setHours(0, 0, 0, 0)) /
          86_400_000,
      ) + 1
    : 0
  $: adds = cmp.adds

  const VERDICT: Record<Verdict, { label: string; tone: string }> = {
    recorded: { label: "Recorded in Agworld", tone: "ok" },
    planned: { label: "Planned in Agworld, not recorded", tone: "warn" },
    missing: { label: "Not in Agworld", tone: "bad" },
    aside: { label: "Not a job Agworld records", tone: "" },
  }
  $: status = unlinked
    ? { label: "Field not linked to Agworld", tone: "" }
    : verdict
      ? VERDICT[verdict]
      : null

  const band = (h: Hour) => deltaTBand(h.deltaT)
</script>

<article class="wr" style="--wr:{colour}">
  <header class="wr-head">
    <div class="min-w-0 flex-1">
      <p class="wr-over">Work report · AgSKAN</p>
      <h2 class="wr-title">
        {report.work}<span>{fieldName}</span>
      </h2>
      <p class="wr-sub">
        {span(report.start, report.end)}
        {#if report.stages.length}· done in {report.stages.length} parts{/if}
        {#if report.operations.length}
          · Operation: {report.operations.join(", ")}{/if}
        {#if report.guessed}· kind of work guessed from the trail{/if}
      </p>
      <div class="wr-pills">
        {#if status}
          <span class="wr-pill {status.tone}">{status.label}</span>
        {/if}
        {#if crop}<span class="wr-pill">{crop}</span>{/if}
        {#if !unlinked && adds && verdict !== "aside"}
          <span class="wr-pill add">Adds {adds} things Agworld lacks</span>
        {/if}
      </div>
    </div>
  </header>

  {#if view === "diff"}
    <section class="wr-sec">
      <h3>Plan, actual and AgSKAN</h3>
      <p class="wr-lead">
        {#if cmp.differs}
          <b>{cmp.differs} thing{cmp.differs === 1 ? "" : "s"}</b>
          {cmp.differs === 1 ? "differs" : "differ"}.
        {:else}
          Nothing differs.
        {/if}
        {#if cmp.adds}{cmp.adds} only AgSKAN has.{/if}
      </p>
      <div
        class="wr-cmp"
        style="--cols:{1 + (cmp.hasPlan ? 1 : 0) + (cmp.hasActual ? 1 : 0)}"
      >
        <div class="wr-cmp-h">
          <span></span>
          {#if cmp.hasPlan}<span>Plan</span>{/if}
          {#if cmp.hasActual}
            <span>Actual{actuals.length > 1 ? "s" : ""}</span>
          {/if}
          <span>AgSKAN</span>
          <span></span>
        </div>
        {#each cmp.rows as r (r.id)}
          <div class="wr-cmp-r">
            <span class="wr-cmp-l">{r.label}</span>
            {#if cmp.hasPlan}
              <span class="wr-cmp-v" data-k="Plan">
                <span class:wr-empty={blank(r.plan)}>{r.plan}</span>
              </span>
            {/if}
            {#if cmp.hasActual}
              <span class="wr-cmp-v" data-k="Actual">
                <span class:wr-empty={blank(r.actual)}>{r.actual}</span>
              </span>
            {/if}
            <span class="wr-cmp-v" data-k="AgSKAN"><b>{r.agskan}</b></span>
            <span class="wr-cmp-t">
              {#if r.tone === "differs"}
                <span class="wr-differs">{r.note || "Differs"}</span>
              {:else if r.tone === "adds"}
                <span class="wr-adds">{r.note || "Only AgSKAN"}</span>
              {:else if r.tone === "same"}
                <span class="wr-same">Agrees</span>
              {:else if r.note}
                <span class="wr-same">{r.note}</span>
              {/if}
            </span>
          </div>
        {/each}
      </div>
    </section>

    {#if cmp.inputs.length}
      <section class="wr-sec">
        <h3>Inputs, planned and recorded</h3>
        <div class="overflow-x-auto">
          <table class="wr-table">
            <thead>
              <tr>
                <th>Input</th>
                <th class="r">Planned</th>
                <th class="r">Recorded</th>
                {#if diffPriced}
                  <th class="r">Planned cost</th>
                  <th class="r">Recorded cost</th>
                {/if}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {#each cmp.inputs as l (l.key)}
                <tr>
                  <td>
                    <b>{l.name}</b>
                    <em>{l.kind === "seeding" ? "Seed" : "Product"}</em>
                  </td>
                  <td class="r">{l.planned ? qty(l.planned, 3) : "–"}</td>
                  <td class="r">{l.recorded ? qty(l.recorded, 3) : "–"}</td>
                  {#if diffPriced}
                    <td class="r"
                      >{l.plannedCost ? money(l.plannedCost) : "–"}</td
                    >
                    <td class="r"
                      >{l.recordedCost ? money(l.recordedCost) : "–"}</td
                    >
                  {/if}
                  <td class="r">
                    {#if l.state === "same"}
                      <span class="wr-same">{INPUT_STATE[l.state]}</span>
                    {:else}
                      <span class="wr-differs">{INPUT_STATE[l.state]}</span>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>
    {/if}

    <p class="wr-note">
      Area counts as the same within 5%, a rate within 3%. People are matched by
      first name. Nothing here has been sent to Agworld.
    </p>
  {:else}
    <div class="wr-tiles">
      <div class="wr-tile">
        <span>Ground covered</span>
        <b>{g ? num(g.coveredHa, 1) : "–"}<i> ha</i></b>
        <small>
          {#if !g}
            Working it out…
          {:else if g.ofStated !== null}
            {pct(g.ofStated)} of the field's {num(g.statedHa, 0)} ha
          {:else}
            {pct(g.ofField)} of the boundary
          {/if}
        </small>
      </div>
      <div class="wr-tile">
        <span>Gone over twice</span>
        <b>{g ? pct(g.overlapShare) : "–"}</b>
        <small>{g ? `${num(g.overlapHa, 1)} ha` : ""}</small>
      </div>
      <div class="wr-tile">
        <span>Machine time</span>
        <b>{fmtDuration(report.path.seconds)}</b>
        <small>
          {rigs} machine{rigs === 1 ? "" : "s"} ·
          {names.length} driver{names.length === 1 ? "" : "s"}
        </small>
      </div>
      <div class="wr-tile wr-wx">
        <span>Weather</span>
        {#if w}
          <b>
            <span class="wr-ico">{@html forecastIcon(w.code)}</span>
            {tempRange(w.tempMin, w.tempMax)}
          </b>
          <small>
            {w.windAvg !== null
              ? `${w.windFrom} ${Math.round(w.windAvg)} km/h`
              : ""}
            {w.rain > 0.05 ? ` · ${num(w.rain, 1)} mm` : ""}
          </small>
        {:else}
          <b>–</b>
          <small>
            {weatherState === "wait" ? "Reading…" : "None for these hours"}
          </small>
        {/if}
      </div>
    </div>

    <div class="wr-show" role="group" aria-label="What the report shows">
      {#each SECTIONS as s (s.id)}
        {#if (s.id !== "parts" || report.stages.length) && (s.id !== "agworld" || !sources.length)}
          <button
            class="wr-chip"
            class:on={on.has(s.id)}
            aria-pressed={on.has(s.id)}
            on:click={() => toggle(s.id)}
          >
            <Icon
              icon={on.has(s.id)
                ? "solar:check-circle-bold"
                : "solar:add-circle-linear"}
              width="14"
              height="14"
            />
            {s.label}
          </button>
        {/if}
      {/each}
    </div>

    {#if on.has("map") && (clip || picture)}
      <section class="wr-sec">
        <h3>Map</h3>
        <div class="wr-maps" class:one={!clip || !picture}>
          {#if clip}
            <figure>
              <img src={clip} alt="The field when the job finished" />
              <figcaption>The map as the job finished</figcaption>
            </figure>
          {/if}
          {#if picture}
            <figure>
              <div class="wr-pic">
                <img src={picture} alt="Ground covered" />
              </div>
              <figcaption class="wr-key">
                <span><i class="once"></i>Once</span>
                <span><i class="twice"></i>Twice or more</span>
                <span><i class="missed"></i>Missed</span>
                {#if g?.neverHa}<span><i class="never"></i>Never worked</span
                  >{/if}
              </figcaption>
            </figure>
          {/if}
        </div>
      </section>
    {/if}

    {#if on.has("crew")}
      <section class="wr-sec">
        <h3>Who worked</h3>
        <div class="overflow-x-auto">
          <table class="wr-table">
            <thead>
              <tr>
                <th>Driver</th><th>Machine</th><th>In the field</th>
                <th class="r">Moving</th><th class="r">Distance</th>
                <th class="r">Area</th><th class="r">Speed</th>
              </tr>
            </thead>
            <tbody>
              {#each report.crew as c (c.id)}
                <tr>
                  <td>
                    <span
                      class="wr-dot"
                      style="background:{drawColour(c.colour)}"
                    ></span>
                    <b>{c.name}</b>
                    {#if !c.recorded}<em>device name</em>{/if}
                  </td>
                  <td>{machineFor(c.art).label} · {num(c.width, 0)} m</td>
                  <td>{span(c.start, c.end)}</td>
                  <td class="r">{fmtDuration(c.seconds)}</td>
                  <td class="r">{num(c.metres / 1000, 1)} km</td>
                  <td class="r">{num(c.areaHa, 1)} ha</td>
                  <td class="r">{round(c.kmh, 1)} km/h</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        {#if report.crew.some((c) => !c.recorded)}
          <p class="wr-note">
            "Device name" means nobody picked a driver, so the trail carries the
            name of the phone or tablet it was recorded on.
          </p>
        {/if}
      </section>
    {/if}

    {#if on.has("parts") && report.stages.length}
      <section class="wr-sec">
        <h3>Part by part</h3>
        <p class="wr-lead">
          Done in {report.stages.length} parts over {partDays} days, each on ground
          the others left, so they are one job.
        </p>
        <div class="wr-parts">
          {#each report.stages as st, i}
            <figure class="wr-part">
              {#if partPictures[i]}
                <div class="wr-pic">
                  <img
                    src={partPictures[i]}
                    alt="Ground covered in part {i + 1}"
                  />
                </div>
              {/if}
              <figcaption>
                <b>{i + 1}. {span(st.start, st.end)}</b>
                <span>{st.names.join(", ")}</span>
                <span>
                  {#if st.freshHa !== null}
                    {num(st.freshHa, 1)} ha of new ground{#if (st.againHa ?? 0) > 0.5},
                      {num(st.againHa, 1)} ha already done{/if}
                  {:else}
                    {num(st.areaHa, 0)} ha by width × distance
                  {/if}
                </span>
                <span>
                  {fmtDuration(st.seconds)} · {num(st.metres / 1000, 1)} km
                </span>
                {#if partWx(st)}<span>{partWx(st)}</span>{/if}
              </figcaption>
            </figure>
          {/each}
          {#if picture}
            <figure class="wr-part wr-whole">
              <div class="wr-pic">
                <img src={picture} alt="All parts together" />
              </div>
              <figcaption>
                <b>All together</b>
                {#if g}
                  <span>{num(g.coveredHa, 1)} ha covered</span>
                  <span>{num(g.overlapHa, 1)} ha gone over twice</span>
                {/if}
              </figcaption>
            </figure>
          {/if}
        </div>
        <p class="wr-key wr-partkey">
          <span><i class="once"></i>This part</span>
          <span><i class="before"></i>Parts before it</span>
          <span><i class="missed"></i>Not done yet</span>
        </p>
      </section>
    {/if}

    {#if on.has("inputs")}
      <section class="wr-sec">
        <h3>Inputs</h3>
        {#if unlinked}
          <p class="wr-note">
            AgSKAN's trails do not carry products, and no Agworld field lines up
            with this one to take them from.
          </p>
        {:else if reading}
          <p class="wr-note">Reading the inputs from Agworld…</p>
        {:else if inputs.length}
          <p class="wr-lead">
            {inputsFrom}{agArea ? `, over ${num(agArea, 1)} ha` : ""}.
          </p>
          <div class="overflow-x-auto">
            <table class="wr-table">
              <thead>
                <tr>
                  <th>Input</th>
                  <th class="r">Rate</th>
                  <th class="r">Agworld's total</th>
                  <th class="r"
                    >On the {g ? num(g.coveredHa, 1) : "–"} ha covered</th
                  >
                  <th class="r">Counting the doubles</th>
                  {#if priced}<th class="r">Agworld's cost</th>{/if}
                </tr>
              </thead>
              <tbody>
                {#each inputs as l (l.key)}
                  <tr>
                    <td>
                      <b>{l.name}</b>
                      <em>{l.kind === "seeding" ? "Seed" : "Product"}</em>
                    </td>
                    <td class="r">{qty(l.rate, 3)}</td>
                    <td class="r">{qty(l.total, 1)}</td>
                    <td class="r"
                      ><b>{inputAmount(l.rate, g?.coveredHa ?? null) ?? "–"}</b
                      ></td
                    >
                    <td class="r"
                      >{inputAmount(l.rate, g?.appliedHa ?? null) ?? "–"}</td
                    >
                    {#if priced}
                      <td class="r" title="Unit cost {qty(l.unitCost, 3)}"
                        >{l.cost ? money(l.cost) : "–"}</td
                      >
                    {/if}
                  </tr>
                {/each}
                {#if priced && inputs.length > 1}
                  <tr class="wr-sum">
                    <td colspan="5">All inputs</td>
                    <td class="r">{money(inputsCost)}</td>
                  </tr>
                {/if}
              </tbody>
            </table>
          </div>
          <p class="wr-note">
            Rates and products are Agworld's. The last two columns put each rate
            over the ground the trails show: once over, and with the ground gone
            over twice counted twice. A rate that is not per hectare, such as an
            adjuvant per 100 L, has no ground total.
          </p>
        {:else}
          <p class="wr-note">
            {#if actual || plan}
              Agworld's record for this job lists no products or seed.
            {:else}
              Nothing in Agworld for this job, and AgSKAN's trails do not carry
              products, so there are no inputs to show.
            {/if}
          </p>
        {/if}
      </section>
    {/if}

    {#if on.has("ground")}
      <section class="wr-sec">
        <h3>Ground covered</h3>
        {#if g}
          <div class="wr-bar" aria-hidden="true">
            {#each bar as p (p.id)}
              <span class={p.id} style="width:{p.share * 100}%"></span>
            {/each}
          </div>
          <div class="wr-legend">
            {#each bar as p (p.id)}
              <span
                ><i class={p.id}></i>{p.label}
                <b>{num(p.ha, 1)} ha</b></span
              >
            {/each}
          </div>
          <dl class="wr-facts">
            {#if g.ofStated !== null}
              <div>
                <dt>Of the field's own area</dt>
                <dd>{pct(g.ofStated)}</dd>
                <small
                  >{num(g.coveredHa, 1)} of the {num(g.statedHa, 1)} ha on the field's
                  record</small
                >
              </div>
            {/if}
            <div>
              <dt>Of the drawn boundary</dt>
              <dd>{pct(g.ofField)}</dd>
              <small>The line on the map holds {num(g.fieldHa, 1)} ha</small>
            </div>
            <div>
              <dt>Of ground machines work</dt>
              <dd>{pct(g.ofWorked)}</dd>
              <small>
                {#if g.workedHa !== null}
                  {num(g.workedHa, 1)} ha has been worked by one of {g.basis} jobs
                {:else}
                  Needs two full jobs in the period to tell
                {/if}
              </small>
            </div>
            <div>
              <dt>Never worked</dt>
              <dd>{g.neverHa !== null ? `${num(g.neverHa, 1)} ha` : "–"}</dd>
              <small>Trees, rock, water or corners no job has been on</small>
            </div>
            <div>
              <dt>Outside the boundary</dt>
              <dd>{num(g.outsideHa, 1)} ha</dd>
              <small>Worked over the line</small>
            </div>
          </dl>
          <p class="wr-note">
            A boundary often holds ground nobody farms, so a finished job can
            sit well under 100% of it. "Never worked" is what no seeding,
            spraying, spreading or harvest in this period has touched.
            {#if g.statedHa && g.workedHa !== null}
              Here the trails put the farmed ground at {num(g.workedHa, 0)} ha, against
              {num(g.statedHa, 0)} ha on the field's record.
            {/if}
          </p>
        {:else}
          <p class="wr-note">Working out the ground…</p>
        {/if}
      </section>
    {/if}

    {#if on.has("overlap") && g}
      <section class="wr-sec">
        <h3>Overlap</h3>
        <dl class="wr-facts">
          <div>
            <dt>Gone over twice</dt>
            <dd>{num(g.overlapHa, 1)} ha</dd>
            <small>{pct(g.overlapShare, 1)} of the ground covered</small>
          </div>
          <div>
            <dt>Width × distance</dt>
            <dd>{num(g.appliedHa, 1)} ha</dd>
            <small>What a rate was put on, counting the doubles</small>
          </div>
          <div>
            <dt>Extra over a perfect job</dt>
            <dd>
              {g.coveredHa > 0
                ? pct(Math.max(0, g.appliedHa / g.coveredHa - 1), 1)
                : "–"}
            </dd>
            <small>More product, seed or fuel than the ground needed</small>
          </div>
        </dl>
      </section>
    {/if}

    {#if on.has("path")}
      <section class="wr-sec">
        <h3>Path</h3>
        <dl class="wr-facts tight">
          <div>
            <dt>Driven in the field</dt>
            <dd>{num(report.path.metres / 1000, 1)} km</dd>
          </div>
          <div>
            <dt>First in to last out</dt>
            <dd>{fmtDuration(report.path.spanSeconds)}</dd>
          </div>
          <div>
            <dt>Working speed</dt>
            <dd>{round(report.path.kmh, 1)} km/h</dd>
          </div>
          <div>
            <dt>Fastest</dt>
            <dd>{round(report.path.topKmh, 0)} km/h</dd>
          </div>
          <div>
            <dt>Work rate</dt>
            <dd>{round(report.path.haPerHour, 1)} ha/h</dd>
          </div>
          <div>
            <dt>Visits to the field</dt>
            <dd>{report.path.visits}</dd>
          </div>
          <div>
            <dt>Trails</dt>
            <dd>{report.path.trails}</dd>
          </div>
          <div>
            <dt>GPS points</dt>
            <dd>{num(report.path.points, 0)}</dd>
          </div>
        </dl>
      </section>
    {/if}

    {#if on.has("weather")}
      <section class="wr-sec">
        <h3>Weather, hour by hour</h3>
        {#if report.hours.length}
          <div class="wr-hours">
            {#each report.hours as h, i (h.t)}
              {@const newDay = i === 0 || !sameDay(h.t, report.hours[i - 1].t)}
              <div class="wr-hour" class:newday={newDay && i > 0}>
                <span class="wr-day">{newDay ? dm(h.t) : ""}</span>
                <b>{hour(h.t)}</b>
                <span class="wr-ico" title={wmoDesc(h.code ?? -1)}
                  >{@html forecastIcon(h.code)}</span
                >
                <strong
                  >{h.temp !== null ? `${Math.round(h.temp)}°` : "–"}</strong
                >
                <span class="wr-wind">
                  {#if h.windDeg !== null}
                    <svg
                      viewBox="0 0 12 12"
                      width="10"
                      height="10"
                      style="transform:rotate({h.windDeg + 180}deg)"
                      ><path
                        d="M6 1 L10 10 L6 8 L2 10 Z"
                        fill="currentColor"
                      /></svg
                    >
                  {/if}
                  {h.wind !== null ? Math.round(h.wind) : "–"}
                </span>
                <span class="wr-dim">{compass(h.windDeg)}</span>
                <span class="wr-dim"
                  >{h.gust !== null ? `g ${Math.round(h.gust)}` : ""}</span
                >
                <span class="wr-dim"
                  >{h.humidity !== null
                    ? `${Math.round(h.humidity)}%`
                    : ""}</span
                >
                <span class="wr-dt {band(h) ?? ''}"
                  >{h.deltaT !== null ? num(h.deltaT, 1) : "–"}</span
                >
                <span class="wr-rain" class:wet={(h.rain ?? 0) > 0.05}
                  >{(h.rain ?? 0) > 0.05 ? `${num(h.rain, 1)}` : "0"}</span
                >
              </div>
            {/each}
          </div>
          <p class="wr-note">
            Each column: hour, sky, temperature, wind (km/h, the way it blew
            from), gusts, humidity, Delta T and rain (mm).
            {#if spraying}
              Delta T is green from 2 to 8, the usual spraying window.
            {/if}
            {report.weatherSource}, for the field's area.
          </p>
        {:else}
          <p class="wr-note">
            {weatherState === "wait"
              ? "Reading the weather…"
              : "No weather came back for these hours."}
          </p>
        {/if}
      </section>
    {/if}

    {#if on.has("agworld") && !sources.length}
      <section class="wr-sec">
        <h3>For Agworld</h3>
        {#if unlinked}
          <p class="wr-note">
            No Agworld field lines up with this one, so there is no record to
            set this beside.
          </p>
        {:else}
          <p class="wr-lead">
            Nothing in Agworld for this job. This is what a new actual could
            start with.
          </p>
          <div class="overflow-x-auto">
            <table class="wr-table wr-fill">
              <tbody>
                {#each cmp.rows.filter((r) => r.id !== "cost" && r.id !== "inputs") as r (r.id)}
                  <tr>
                    <td class="wr-dim">{r.label}</td>
                    <td><b>{r.agskan}</b></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          <p class="wr-note">
            Nothing here has been sent. It shows what AgSKAN could hand over
            once Agworld opens a way to write to it.
          </p>
        {/if}
      </section>
    {/if}
  {/if}
</article>

<style>
  .wr {
    --line: oklch(var(--b3));
    color: oklch(var(--contrast-content));
  }
  .wr-head {
    display: flex;
    gap: 14px;
    padding: 4px 0 14px 14px;
    border-left: 4px solid var(--wr);
  }
  .wr-over {
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--wr);
  }
  .wr-title {
    margin-top: 2px;
    font-size: 24px;
    font-weight: 800;
    line-height: 1.15;
  }
  .wr-title span {
    margin-left: 10px;
    font-weight: 500;
    opacity: 0.65;
  }
  .wr-sub {
    margin-top: 4px;
    font-size: 12.5px;
    opacity: 0.7;
  }
  .wr-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }
  .wr-pill {
    padding: 2px 9px;
    border: 1px solid var(--line);
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
  }
  .wr-pill.ok {
    border-color: transparent;
    color: #052e16;
    background: #4ade80;
  }
  .wr-pill.warn {
    border-color: transparent;
    color: #422006;
    background: #fbbf24;
  }
  .wr-pill.bad {
    border-color: transparent;
    color: #fff;
    background: #dc2626;
  }
  .wr-pill.add {
    border-color: #4ade80;
    color: #4ade80;
  }

  .wr-tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .wr-tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: oklch(var(--b3) / 0.35);
  }
  .wr-tile > span {
    font-size: 10.5px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    opacity: 0.55;
  }
  .wr-tile b {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 22px;
    font-weight: 800;
    line-height: 1.1;
  }
  .wr-tile b i {
    font-size: 13px;
    font-style: normal;
    font-weight: 600;
    opacity: 0.6;
  }
  .wr-tile small {
    font-size: 11.5px;
    opacity: 0.65;
  }
  .wr-ico {
    display: inline-flex;
  }
  .wr-ico :global(svg) {
    width: 26px;
    height: 26px;
  }

  .wr-show {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 12px;
    padding: 10px 0;
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
  }
  .wr-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 9px 3px 7px;
    border: 1px solid var(--line);
    border-radius: 999px;
    font-size: 11.5px;
    opacity: 0.55;
  }
  .wr-chip.on {
    border-color: oklch(var(--contrast-content) / 0.45);
    background: oklch(var(--b3) / 0.6);
    opacity: 1;
  }

  .wr-sec {
    padding: 16px 0 4px;
  }
  .wr-sec + .wr-sec {
    margin-top: 12px;
    border-top: 1px solid var(--line);
  }
  .wr-sec h3 {
    margin-bottom: 10px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    opacity: 0.6;
  }
  .wr-note {
    margin-top: 8px;
    font-size: 11.5px;
    line-height: 1.45;
    opacity: 0.55;
  }
  .wr-lead {
    margin-bottom: 8px;
    font-size: 13px;
  }

  .wr-maps {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .wr-maps.one {
    grid-template-columns: minmax(0, 420px);
  }
  .wr-maps figure > img,
  .wr-pic {
    width: 100%;
    aspect-ratio: 1;
    border: 1px solid var(--line);
    border-radius: 12px;
    object-fit: cover;
  }
  .wr-pic {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 10px;
    background: #0b1210;
  }
  .wr-pic img {
    max-width: 100%;
    max-height: 100%;
    image-rendering: pixelated;
  }
  .wr-parts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 10px;
  }
  .wr-part .wr-pic {
    padding: 6px;
  }
  .wr-part figcaption {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin-top: 6px;
    font-size: 11.5px;
    line-height: 1.35;
  }
  .wr-part figcaption span {
    opacity: 0.65;
  }
  .wr-whole .wr-pic {
    border-color: var(--wr);
  }
  .wr-partkey {
    margin-top: 10px;
    font-size: 11px;
    opacity: 0.6;
  }
  .before {
    background: color-mix(in srgb, var(--wr) 38%, #3f3f46);
  }
  .wr-sum td {
    font-weight: 700;
  }
  .wr-maps figcaption {
    margin-top: 6px;
    font-size: 11px;
    opacity: 0.6;
  }
  .wr-key,
  .wr-legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
  }
  .wr-key i,
  .wr-legend i {
    display: inline-block;
    width: 9px;
    height: 9px;
    margin-right: 5px;
    border-radius: 2px;
  }
  .once {
    background: var(--wr);
  }
  .twice {
    background: #fde68a;
  }
  .missed {
    background: #3f3f46;
  }
  .never {
    background: repeating-linear-gradient(
      45deg,
      #1f2937 0 3px,
      #4b5563 3px 5px
    );
  }

  .wr-bar {
    display: flex;
    height: 18px;
    border-radius: 6px;
    overflow: hidden;
    background: #18181b;
  }
  .wr-bar span + span {
    border-left: 1px solid rgb(0 0 0 / 0.5);
  }
  .wr-legend {
    margin-top: 8px;
    font-size: 12px;
  }
  .wr-legend b {
    margin-left: 4px;
  }

  .wr-facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 12px 16px;
    margin-top: 12px;
  }
  .wr-facts.tight {
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    margin-top: 0;
  }
  .wr-facts dt {
    font-size: 11px;
    opacity: 0.55;
  }
  .wr-facts dd {
    font-size: 18px;
    font-weight: 700;
    line-height: 1.25;
  }
  .wr-facts small {
    display: block;
    font-size: 11px;
    line-height: 1.35;
    opacity: 0.55;
  }

  .wr-table {
    width: 100%;
    font-size: 12.5px;
    border-collapse: collapse;
  }
  .wr-table th {
    padding: 4px 10px 6px 0;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-align: left;
    text-transform: uppercase;
    white-space: nowrap;
    opacity: 0.5;
  }
  .wr-table td {
    padding: 7px 10px 7px 0;
    border-top: 1px solid var(--line);
    vertical-align: top;
  }
  .wr-table .r {
    text-align: right;
    white-space: nowrap;
  }
  .wr-table td:last-child,
  .wr-table th:last-child {
    padding-right: 0;
  }
  .wr-table em {
    margin-left: 4px;
    font-size: 10.5px;
    font-style: normal;
    opacity: 0.5;
  }
  .wr-dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-right: 6px;
    border-radius: 999px;
  }
  .wr-dim {
    opacity: 0.55;
  }
  .wr-empty {
    font-style: italic;
    opacity: 0.45;
  }
  .wr-adds {
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 700;
    white-space: nowrap;
    color: #052e16;
    background: #4ade80;
  }
  .wr-cmp {
    font-size: 12.5px;
  }
  .wr-cmp-h,
  .wr-cmp-r {
    display: grid;
    grid-template-columns:
      104px repeat(var(--cols), minmax(0, 1fr))
      minmax(72px, auto);
    gap: 4px 12px;
    align-items: start;
  }
  .wr-cmp-h {
    padding: 4px 0 6px;
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    opacity: 0.5;
  }
  .wr-cmp-r {
    padding: 7px 0;
    border-top: 1px solid var(--line);
  }
  .wr-cmp-l {
    opacity: 0.55;
  }
  .wr-cmp-v {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .wr-cmp-t {
    text-align: right;
  }
  .wr-cmp-t .wr-differs,
  .wr-cmp-t .wr-adds {
    display: inline-block;
    white-space: normal;
    text-align: center;
  }
  @media (max-width: 640px) {
    .wr-cmp-h {
      display: none;
    }
    .wr-cmp-r {
      grid-template-columns: 56px minmax(0, 1fr);
      padding: 10px 0;
    }
    .wr-cmp-l {
      grid-column: 1 / 2;
      grid-row: 1;
      font-weight: 700;
      opacity: 1;
      white-space: nowrap;
    }
    .wr-cmp-t {
      grid-column: 2 / 3;
      grid-row: 1;
    }
    .wr-cmp-v {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: 56px minmax(0, 1fr);
      gap: 12px;
    }
    .wr-cmp-v::before {
      content: attr(data-k);
      font-size: 11px;
      line-height: 1.7;
      opacity: 0.5;
    }
  }
  .wr-differs {
    padding: 1px 7px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 700;
    white-space: nowrap;
    color: #451a03;
    background: #fbbf24;
  }
  .wr-same {
    font-size: 11px;
    white-space: nowrap;
    opacity: 0.55;
  }

  .wr-hours {
    display: flex;
    padding-bottom: 6px;
    overflow-x: auto;
  }
  .wr-hour {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    width: 46px;
    padding: 0 2px 6px;
    font-size: 11px;
  }
  .wr-hour.newday {
    margin-left: 8px;
    border-left: 1px solid var(--line);
  }
  .wr-day {
    height: 14px;
    font-size: 10px;
    font-weight: 700;
    white-space: nowrap;
    opacity: 0.6;
  }
  .wr-hour b {
    font-weight: 600;
    opacity: 0.75;
  }
  .wr-hour strong {
    font-size: 14px;
  }
  .wr-wind {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-weight: 600;
  }
  .wr-dt {
    min-width: 30px;
    padding: 0 4px;
    border-radius: 6px;
    font-weight: 700;
    text-align: center;
  }
  .wr-dt.good {
    color: #052e16;
    background: #4ade80;
  }
  .wr-dt.edge {
    color: #422006;
    background: #fbbf24;
  }
  .wr-dt.out {
    color: #fff;
    background: #b91c1c;
  }
  .wr-rain {
    opacity: 0.35;
  }
  .wr-rain.wet {
    font-weight: 700;
    color: #38bdf8;
    opacity: 1;
  }

  @media (max-width: 640px) {
    .wr-tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .wr-title {
      font-size: 20px;
    }
    .wr-maps {
      grid-template-columns: 1fr;
    }
  }
</style>
