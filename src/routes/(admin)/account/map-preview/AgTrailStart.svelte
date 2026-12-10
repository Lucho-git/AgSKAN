<script lang="ts">
  /**
   * Before a trail starts: the Agworld job this machine is most likely here
   * to do, to agree to. The closest paddock with an open job of the
   * machine's kind, the earliest due first, with what it puts on. What is
   * agreed to is the trail's input for the whole session, so every paddock
   * it covers goes against the right record. Agworld is only read.
   */
  import { createEventDispatcher, onMount } from "svelte"
  import { fly } from "svelte/transition"
  import { LoaderCircle, X } from "lucide-svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import { JOB_KINDS } from "$lib/agworld/format"
  import { dueWords } from "$lib/agworld/jobClaims"
  import { loadJob, type JobFull } from "$lib/agworld/jobs"
  import { agWorkOf } from "$lib/agworld/parallels"
  import type { Work } from "$lib/agworld/passes"
  import {
    mixOf,
    type Ground,
    type LngLat,
    type TrailInput,
  } from "$lib/agworld/trailJobs"
  import { inputOf, pickJobs, type JobPick } from "./agTrailJob"

  export let account: AgworldAccount
  /** The stand-in season, not the farm's real jobs. */
  export let demo = false
  /** Where the machine is. */
  export let at: LngLat
  export let paddocks: Ground[] = []
  /** What this machine does. */
  export let work: Work
  /** "Boomspray", for when nothing suits it. */
  export let machine = ""

  const dispatch = createEventDispatcher<{
    /** Start the trail: on this job, or on none. */
    start: TrailInput | null
    close: void
  }>()

  let pick: JobPick | null = null
  let index = 0
  onMount(async () => {
    try {
      pick = await pickJobs(account, demo, at, paddocks, work)
    } catch {
      pick = { ground: null, rows: [] }
    }
  })

  $: row = pick?.rows[index] ?? null
  // The job in full, for its mix: undefined while it is being read.
  let full: JobFull | null | undefined = undefined
  let fullFor = ""
  $: if (row && row.id !== fullFor) read(row.id)
  async function read(id: string) {
    fullFor = id
    full = undefined
    const got = await loadJob(account, id).catch(() => null)
    if (fullFor === id) full = got
  }

  $: named = row ? agWorkOf(row) : null
  $: doing = named && named !== "Inputs" ? named : work
  $: verb = doing === "Other work" || doing === "Support" ? "Working" : doing
  $: mix = full ? mixOf(full) : []
  $: due = row ? dueWords(row.dueAt) : null

  function agree() {
    if (!full || !pick?.ground) return
    dispatch("start", inputOf(full, pick.ground, work))
  }

  const rise = (node: Element) => {
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches
    return fly(node, { y: reduced ? 0 : 16, duration: reduced ? 0 : 150 })
  }
</script>

<div class="mn-card agt" in:rise>
  <div class="agt-head">
    <p class="lp-eyebrow">Agworld job{demo ? " · demo season" : ""}</p>
    <button
      type="button"
      class="mn-icon-button"
      aria-label="Close"
      on:click={() => dispatch("close")}
    >
      <X size={22} />
    </button>
  </div>

  {#if !pick}
    <h2 class="mn-card-title agt-wait">
      <LoaderCircle size={20} /> Finding the job here…
    </h2>
  {:else if !row || !pick.ground}
    <h2 class="mn-card-title">
      No {work === "Other work" ? "" : work.toLowerCase() + " "}job {pick.ground
        ? `on ${pick.ground.name}`
        : "near here"}
    </h2>
    <p class="mn-card-text">
      Agworld has nothing open for a {machine.toLowerCase() || "machine"} here. The
      trail records as usual.
    </p>
    <div class="mn-card-actions one">
      <button
        type="button"
        class="lp-btn lp-btn-primary"
        on:click={() => dispatch("start", null)}
      >
        Start trail
      </button>
    </div>
  {:else}
    <h2 class="mn-card-title">{verb} {pick.ground.name}?</h2>
    <p class="agt-job">
      <strong>{row.name}</strong>
      <span>
        {JOB_KINDS[row.kind].label}{due ? ` · ${due.text}` : ""}
      </span>
    </p>
    {#if full === undefined}
      <p class="mn-card-text agt-wait">
        <LoaderCircle size={16} /> Reading the mix…
      </p>
    {:else if mix.length}
      <ul class="agt-mix">
        {#each mix as line, i (i)}
          <li>
            <span>{line.name}</span>
            <strong>{line.rate}</strong>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="mn-card-text">
        {full ? "No products listed on this job." : "Couldn't read this job."}
      </p>
    {/if}
    <div class="mn-card-actions" class:one={pick.rows.length < 2}>
      {#if pick.rows.length > 1}
        <button
          type="button"
          class="lp-btn lp-btn-ghost"
          on:click={() => (index = (index + 1) % (pick?.rows.length ?? 1))}
        >
          Another job ({index + 1} of {pick.rows.length})
        </button>
      {/if}
      <button
        type="button"
        class="lp-btn lp-btn-primary"
        disabled={!full}
        on:click={agree}
      >
        Yes, start trail
      </button>
    </div>
    <button
      type="button"
      class="agt-plain"
      on:click={() => dispatch("start", null)}
    >
      Start without a job
    </button>
  {/if}
</div>

<style>
  .agt-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .agt-head .mn-icon-button {
    width: 36px;
    height: 36px;
    margin: -6px -6px -6px 0;
    color: var(--lp-ink);
  }
  .agt-wait {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .agt-wait :global(svg) {
    flex-shrink: 0;
    animation: agt-turn 0.9s linear infinite;
  }
  @keyframes agt-turn {
    to {
      transform: rotate(360deg);
    }
  }
  .agt-job {
    display: grid;
    gap: 1px;
    margin-top: 8px;
  }
  .agt-job strong {
    font-size: 1.02rem;
    font-weight: 800;
    line-height: 1.25;
    color: var(--lp-ink);
    overflow-wrap: anywhere;
  }
  .agt-job span {
    font-size: 0.86rem;
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .agt-mix {
    display: grid;
    max-height: min(11.5rem, 30vh);
    margin: 8px 0 0;
    padding: 2px 12px;
    overflow-y: auto;
    border: 1.5px solid var(--lp-line);
    border-radius: 14px;
    list-style: none;
  }
  .agt-mix li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 0;
    font-size: 0.92rem;
  }
  .agt-mix li + li {
    border-top: 1px solid var(--lp-line);
  }
  .agt-mix span {
    min-width: 0;
    font-weight: 600;
    color: var(--lp-ink);
    overflow-wrap: anywhere;
  }
  .agt-mix strong {
    flex-shrink: 0;
    font-family: var(--lp-mono);
    font-size: 0.82rem;
    font-weight: 700;
    color: var(--lp-ink);
    white-space: nowrap;
  }
  .agt-plain {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    min-height: 42px;
    margin-top: 6px;
    border-radius: 99px;
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--lp-ink-soft);
  }
  .agt-plain:hover {
    background: var(--lp-paper-2);
  }
</style>
