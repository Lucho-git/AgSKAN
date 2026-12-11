<script lang="ts">
  /**
   * Jobs, inside the toolbox: the farm's open plans and work orders in
   * Agworld, the earliest due first. They can be narrowed to one paddock
   * (picked here or tapped on the map) or to the ones this person has.
   * A job opens to its details, where it can be taken or given to one of
   * the crew. Agworld is only read.
   */
  import { createEventDispatcher } from "svelte"
  import { LoaderCircle, Search, X } from "lucide-svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import { loadFieldLinks, type FieldLinks } from "$lib/agworld/agskan"
  import { clearAgworldCache } from "$lib/agworld/client"
  import { JOB_KINDS, byDue, num } from "$lib/agworld/format"
  import {
    claimsByJob,
    dueWords,
    holderWords,
    holding,
    mineOf,
    type JobClaim,
  } from "$lib/agworld/jobClaims"
  import type { JobRow } from "$lib/agworld/jobs"
  import { doneFor, type TrailActual } from "$lib/agworld/trailJobs"
  import {
    loadJobPlace,
    loadOpenJobs,
    loadPaddockJobs,
    loadStandInJobs,
    type JobPlace,
    type OpenJobs,
  } from "$lib/agworld/openJobs"
  import ShapeArt from "$lib/components/mapnext/ShapeArt.svelte"
  import AgJobView from "./AgJobView.svelte"
  import type { CrewRow } from "./liveEngine"
  import type { ClaimedJob, Paddock } from "./liveData"

  /** The farm's Agworld account: undefined while looking, null if none. */
  export let account: AgworldAccount | null | undefined
  /** Show the stand-in season (a testing switch) instead of the real jobs. */
  export let demo = false
  /** This person's id. */
  export let me: string
  export let owner = false
  export let guest = false
  export let claims: JobClaim[] = []
  /** What trails have put against jobs (the stand-in season's trial). */
  export let actuals: TrailActual[] = []
  export let crew: CrewRow[] = []
  export let paddocks: Paddock[] = []
  /** The paddock picked on the map, if one is. */
  export let pickedPaddock: string | null = null
  /** A change is being saved. */
  export let busy = false

  const dispatch = createEventDispatcher<{
    take: ClaimedJob
    give: { job: ClaimedJob; to: { id: string; name: string } }
    accept: string
    release: string
    /** Pick a paddock on the map (its jobs are then listed). */
    pickPaddock: string
    /** Let go of the picked paddock. */
    clearPaddock: void
    /** Show a paddock on the map without leaving the job. */
    lookPaddock: string
  }>()

  type Tab = "all" | "paddock" | "mine"
  let tab: Tab = "all"
  let openId: string | null = null
  const PAGE = 20
  let showing = PAGE

  // ── Every job ──
  let all: OpenJobs | null = null
  let allFor = ""
  $: key = account ? `${account.id}|${demo ? "demo" : "real"}` : ""
  $: if (key !== allFor) loadAll(key)
  async function loadAll(wanted: string) {
    allFor = wanted
    all = null
    paddockJobs = null
    paddockFor = ""
    showing = PAGE
    if (!account) return
    const got = demo
      ? await loadStandInJobs(account)
      : await loadOpenJobs(account)
    if (allFor === wanted) all = got
  }
  function again() {
    if (account) clearAgworldCache(account.id)
    allFor = ""
  }

  // ── Agworld's fields lined up with the map's paddocks ──
  let links: FieldLinks | null = null
  let linksFor = ""
  $: if (account && linksFor !== account.id) loadLinks(account)
  async function loadLinks(acct: AgworldAccount) {
    linksFor = acct.id
    links = null
    const got = await loadFieldLinks(acct)
    if (linksFor === acct.id) links = got
  }

  // ── One paddock's jobs ──
  let paddockId: string | null = null
  let seenPick: string | null = null
  // A paddock tapped on the map (or already picked when this opens)
  // narrows the list to it.
  $: if (pickedPaddock !== seenPick) {
    seenPick = pickedPaddock
    if (pickedPaddock) {
      paddockId = pickedPaddock
      tab = "paddock"
      openId = null
    }
  }
  $: paddock = paddockId
    ? (paddocks.find((p) => p.id === paddockId) ?? null)
    : null
  $: link = paddockId && links ? links.byAgskanField.get(paddockId) : undefined

  let paddockJobs: OpenJobs | null = null
  let paddockFor = ""
  // (The stand-in season needs to know which season it copies, which the
  // full list finds out.)
  $: paddockKey =
    tab === "paddock" && paddockId && links && key && (!demo || all)
      ? `${key}|${paddockId}`
      : ""
  $: if (paddockKey && paddockKey !== paddockFor) loadPaddock(paddockKey)
  async function loadPaddock(wanted: string) {
    paddockFor = wanted
    paddockJobs = null
    showing = PAGE
    const fieldId = link?.agworldFieldId
    if (!account || !fieldId || (demo && !all?.copiedFrom)) {
      paddockJobs = { ok: true, rows: [], partial: false, copiedFrom: null }
      return
    }
    const got = await loadPaddockJobs(
      account,
      fieldId,
      demo ? (all?.copiedFrom ?? null) : null,
    )
    if (paddockFor === wanted) paddockJobs = got
  }

  function choosePaddock(id: string) {
    paddockId = id
    seenPick = id
    dispatch("pickPaddock", id)
  }
  function dropPaddock() {
    paddockId = null
    paddockJobs = null
    paddockFor = ""
    dispatch("clearPaddock")
  }

  let search = ""
  $: wanted = search.trim().toLowerCase()
  $: choices = paddocks
    .filter((p) => !wanted || p.name.toLowerCase().includes(wanted))
    .sort((a, b) => a.name.localeCompare(b.name))

  // ── Who has what ──
  $: byJob = claimsByJob(claims)
  $: held = mineOf(claims, me)
  // A job of mine that the list doesn't hold is shown from what was noted
  // when it was given: its name, its kind and when it is due.
  function fromClaim(claim: JobClaim): JobRow {
    return {
      id: claim.jobId,
      kind: claim.jobKind,
      name: claim.jobName || "(no name)",
      status: "todo",
      dueAt: claim.dueAt,
      fieldIds: [],
    } as unknown as JobRow
  }
  $: known = new Map((all?.rows ?? []).map((row) => [row.id, row]))
  $: mineRows = held
    .map((claim) => known.get(claim.jobId) ?? fromClaim(claim))
    .sort(byDue)

  $: list = tab === "all" ? all : tab === "paddock" ? paddockJobs : null
  $: rows = tab === "mine" ? mineRows : (list?.rows ?? [])
  $: shown = rows.slice(0, showing)

  // Where each job on show is: its first paddock, asked for as it appears.
  let places: Record<string, JobPlace | null> = {}
  const asked = new Set<string>()
  $: if (account) fill(account, shown)
  function fill(acct: AgworldAccount, list: JobRow[]) {
    for (const row of list) {
      if (asked.has(row.id) || !row.fieldIds.length) continue
      asked.add(row.id)
      loadJobPlace(acct, row).then((place) => {
        places = { ...places, [row.id]: place }
      })
    }
  }

  function whereOf(row: JobRow, place: JobPlace | null | undefined): string {
    if (place?.name)
      return place.more > 0 ? `${place.name} +${place.more}` : place.name
    const n = row.fieldIds.length
    return n ? `${n} paddock${n > 1 ? "s" : ""}` : ""
  }

  function setTab(next: Tab) {
    tab = next
    showing = PAGE
  }

  $: openClaim = openId ? (byJob.get(openId) ?? null) : null
</script>

{#if account === undefined}
  <p class="mn-empty agj-wait"><LoaderCircle size={17} /> Looking for jobs</p>
{:else if openId && account}
  <AgJobView
    {account}
    id={openId}
    claim={openClaim}
    {me}
    {owner}
    {guest}
    {crew}
    {links}
    {busy}
    on:back={() => (openId = null)}
    on:take
    on:give
    on:accept
    on:release
    on:look={(e) => dispatch("lookPaddock", e.detail)}
  />
{:else}
  <div class="agj-top">
    <div class="mn-tabs" role="tablist" aria-label="Which jobs">
      <button
        type="button"
        role="tab"
        aria-selected={tab === "all"}
        on:click={() => setTab("all")}
      >
        All
        {#if all?.rows.length}<b>{all.rows.length}</b>{/if}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === "paddock"}
        on:click={() => setTab("paddock")}
      >
        Paddock
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === "mine"}
        on:click={() => setTab("mine")}
      >
        Mine
        {#if held.length}<b>{held.length}</b>{/if}
      </button>
    </div>
    {#if demo}
      <p class="agj-demo">
        Demo season{all?.copiedFrom
          ? `, copied from ${all.copiedFrom.name}`
          : ""}
      </p>
    {/if}
  </div>

  {#if !account && tab !== "mine"}
    <p class="mn-empty">This farm's Agworld jobs can't be read here.</p>
  {:else if tab === "paddock" && !paddockId}
    <p class="agj-hint">Tap a paddock on the map, or pick one.</p>
    <label class="mn-search">
      <Search size={18} />
      <input
        type="search"
        bind:value={search}
        placeholder="Find a paddock"
        autocomplete="off"
      />
    </label>
    <div class="mn-tools">
      {#each choices as choice (choice.id)}
        <button
          type="button"
          class="mn-tool"
          on:click={() => choosePaddock(choice.id)}
        >
          <ShapeArt
            polygons={choice.polygons}
            colour={choice.colour}
            size={34}
          />
          <span class="text">
            <strong>{choice.name}</strong>
            {#if choice.crop}<span>{choice.crop}</span>{/if}
          </span>
        </button>
      {:else}
        <p class="mn-empty">
          {paddocks.length ? "No paddock by that name." : "No paddocks yet."}
        </p>
      {/each}
    </div>
  {:else}
    {#if tab === "paddock"}
      <div class="agj-paddock">
        {#if paddock}
          <ShapeArt
            polygons={paddock.polygons}
            colour={paddock.colour}
            size={30}
          />
        {/if}
        <strong>{paddock?.name ?? "Paddock"}</strong>
        <button
          type="button"
          class="mn-icon-button"
          aria-label="Pick another paddock"
          title="Pick another paddock"
          on:click={dropPaddock}
        >
          <X size={20} />
        </button>
      </div>
    {/if}

    {#if tab !== "mine" && !list}
      <p class="mn-empty agj-wait">
        <LoaderCircle size={17} /> Reading Agworld
      </p>
    {:else if tab !== "mine" && list && !list.ok}
      <p class="mn-empty">
        Couldn't read Agworld just now.
        <button type="button" class="mn-text-button" on:click={again}>
          Try again
        </button>
      </p>
    {:else if !rows.length}
      <p class="mn-empty">
        {#if tab === "mine"}
          You have no jobs. Open one and tap Take it.
        {:else if tab === "paddock" && links && !link?.agworldFieldId}
          This paddock isn't matched to one in Agworld.
        {:else if tab === "paddock"}
          No open jobs on this paddock.
        {:else}
          No open plans or work orders in Agworld.
        {/if}
      </p>
    {:else}
      <div class="mn-tools agj-rows">
        {#each shown as row (row.id)}
          {@const due = dueWords(row.dueAt)}
          {@const claim = byJob.get(row.id)}
          {@const state = holding(claim, me)}
          {@const where = whereOf(row, places[row.id])}
          {@const done = doneFor(actuals, row.id)}
          <button
            type="button"
            class="mn-tool agj-row"
            class:mine={state === "mine" || state === "offered"}
            disabled={!account}
            on:click={() => (openId = row.id)}
          >
            <span class="text">
              <strong>{row.name}</strong>
              <span>
                {JOB_KINDS[row.kind].label}{where ? ` · ${where}` : ""}
              </span>
              {#if state !== "free"}
                <span class="who" class:ask={state === "offered"}>
                  {holderWords(claim, me)}
                </span>
              {/if}
              {#if done.trails}
                <span class="who">
                  {done.complete ? "Completed" : "Part done"} · {num(
                    done.ha,
                    1,
                  )} ha by trail
                </span>
              {/if}
            </span>
            <span class="due" class:late={due.late}>{due.text}</span>
          </button>
        {/each}
      </div>
      {#if rows.length > showing}
        <button
          type="button"
          class="mn-text-button"
          on:click={() => (showing += PAGE)}
        >
          Show more ({rows.length - showing} to go)
        </button>
      {/if}
      {#if list?.partial}
        <p class="agj-hint">Agworld has more than could be listed here.</p>
      {/if}
    {/if}
  {/if}
{/if}

<style>
  .agj-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .agj-demo {
    margin: 0;
    padding: 3px 9px;
    border: 1.5px solid var(--lp-ink);
    border-radius: 99px;
    background: var(--lp-yellow);
    font-family: var(--lp-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: #15261c;
    text-transform: uppercase;
  }
  .agj-hint {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.4;
    color: var(--lp-ink-soft);
  }
  .agj-wait {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .agj-wait :global(svg) {
    animation: agj-turn 0.9s linear infinite;
  }
  @keyframes agj-turn {
    to {
      transform: rotate(360deg);
    }
  }
  .agj-paddock {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 48px;
    padding: 4px 4px 4px 10px;
    border: 1.5px solid var(--lp-ink);
    border-radius: 16px;
    background: var(--lp-card);
    color: var(--lp-ink);
  }
  .agj-paddock strong {
    flex: 1;
    min-width: 0;
    font-size: 1rem;
    font-weight: 700;
    line-height: 1.2;
    overflow-wrap: anywhere;
  }
  .agj-row {
    align-items: flex-start;
    padding: 9px 11px;
  }
  .agj-row .text strong {
    overflow-wrap: anywhere;
  }
  /* (One of yours: the same mark as the one picked in any other list.) */
  .agj-row.mine {
    border-color: var(--lp-ink);
    box-shadow: inset 0 0 0 1px var(--lp-ink);
  }
  .agj-row .text .who {
    font-weight: 700;
    color: var(--lp-ink);
  }
  .agj-row .due {
    flex-shrink: 0;
    padding-top: 1px;
    font-family: var(--lp-mono);
    font-size: 0.76rem;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--lp-ink);
    white-space: nowrap;
  }
  .agj-row .due.late {
    color: var(--lp-rust);
  }
</style>
