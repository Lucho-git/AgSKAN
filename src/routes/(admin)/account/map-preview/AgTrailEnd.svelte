<script lang="ts">
  /**
   * Ending a trail that is on an Agworld job: what it has done, a paddock
   * at a time, as the actual each plan would become. Each can be finished
   * or left open (part done, more to come). Closing this keeps the trail
   * running; deleting the trail puts nothing against any job. Agworld is
   * only read: the page keeps what is put against a job.
   */
  import { createEventDispatcher, onMount } from "svelte"
  import { fly } from "svelte/transition"
  import { LoaderCircle, Trash2, X } from "lucide-svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import {
    haOf,
    type ActualRow,
    type Ground,
    type LngLat,
    type TrailInput,
  } from "$lib/agworld/trailJobs"
  import { summarise } from "./agTrailJob"

  export let account: AgworldAccount
  export let demo = false
  /** What the driver agreed to when the trail started. */
  export let input: TrailInput
  /** The trail so far. */
  export let points: Array<{ at: LngLat; t: number }> = []
  export let swath: number
  export let paddocks: Ground[] = []
  /** The trail is being saved. */
  export let stopping = false
  /** Why it couldn't be saved, when it couldn't. */
  export let problem: string | null = null

  const dispatch = createEventDispatcher<{
    /** Stop and save, with each paddock's row and whether it is finished. */
    stop: Array<ActualRow & { finished: boolean }>
    delete: void
    close: void
  }>()

  let rows: ActualRow[] | null = null
  /** By paddock: finished, or left open. */
  let finished: Record<string, boolean> = {}
  onMount(async () => {
    let got: ActualRow[] = []
    try {
      got = await summarise(account, demo, input, points, swath, paddocks)
    } catch {
      got = []
    }
    finished = Object.fromEntries(got.map((r) => [r.groundId, r.complete]))
    rows = got
  })

  $: verb =
    input.work === "Other work" || input.work === "Support"
      ? "Work"
      : input.work
  $: counted = (rows ?? []).filter((r) => r.jobId)

  /** "74.4 of 120 L" */
  const against = (line: { planned: string; actual: string }) =>
    line.actual && line.planned
      ? `${line.actual.replace(/ [^ ]+$/, "")} of ${line.planned}`
      : line.planned

  // Throwing the trail away takes a second tap.
  let armed = false
  let armTimer: ReturnType<typeof setTimeout> | undefined
  function discard() {
    if (!armed) {
      armed = true
      clearTimeout(armTimer)
      armTimer = setTimeout(() => (armed = false), 3500)
      return
    }
    armed = false
    dispatch("delete")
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
    <p class="lp-eyebrow">Agworld · plan to actual{demo ? " · demo" : ""}</p>
    <button
      type="button"
      class="mn-icon-button"
      aria-label="Close and keep the trail going"
      disabled={stopping}
      on:click={() => dispatch("close")}
    >
      <X size={22} />
    </button>
  </div>
  <h2 class="mn-card-title">{verb} · {input.jobName}</h2>

  {#if !rows}
    <p class="mn-card-text agt-wait">
      <LoaderCircle size={16} /> Adding up the trail…
    </p>
  {:else if !rows.length}
    <p class="mn-card-text">
      The trail hasn't covered ground in a paddock yet, so nothing goes against
      this job.
    </p>
  {:else}
    <ul class="agt-rows">
      {#each rows as row (row.groundId)}
        <li>
          <div class="top">
            <strong>{row.paddock}</strong>
            <span>{haOf(row.doneHa, row.plannedHa)}</span>
          </div>
          {#if row.jobId}
            <div class="bar" aria-hidden="true">
              <i style:width="{Math.round((row.share ?? 0) * 100)}%" />
            </div>
            {#if row.jobName && row.jobName
                .trim()
                .toLowerCase() !== input.jobName.trim().toLowerCase()}
              <p class="lines">{row.jobName}</p>
            {/if}
            {#each row.lines as line, i (i)}
              <p class="lines">
                <span>{line.name}</span>
                <span>{against(line)}</span>
              </p>
            {/each}
            <div class="choice" role="radiogroup" aria-label={row.paddock}>
              <button
                type="button"
                role="radio"
                aria-checked={!finished[row.groundId]}
                class:on={!finished[row.groundId]}
                disabled={stopping}
                on:click={() => (finished[row.groundId] = false)}
              >
                Leave open
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!!finished[row.groundId]}
                class:on={!!finished[row.groundId]}
                disabled={stopping}
                on:click={() => (finished[row.groundId] = true)}
              >
                Complete
              </button>
            </div>
          {:else}
            <p class="lines none">No plan for this job here: not counted.</p>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if problem}
    <p class="mn-warning">{problem}</p>
  {/if}
  <div class="mn-card-actions one">
    <button
      type="button"
      class="lp-btn lp-btn-primary"
      disabled={stopping || !rows}
      on:click={() =>
        dispatch(
          "stop",
          counted.map((r) => ({ ...r, finished: !!finished[r.groundId] })),
        )}
    >
      {stopping
        ? "Saving…"
        : counted.length
          ? "Stop and save to the job"
          : "Stop and save"}
    </button>
  </div>
  <button
    type="button"
    class="mn-discard"
    class:armed
    disabled={stopping}
    on:click={discard}
  >
    <Trash2 size={16} />
    {armed ? "Tap again to delete this trail" : "Delete this trail instead"}
  </button>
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
  .agt-rows {
    display: grid;
    max-height: min(19rem, 42vh);
    margin: 10px 0 0;
    padding: 0 12px;
    overflow-y: auto;
    border: 1.5px solid var(--lp-line);
    border-radius: 14px;
    list-style: none;
  }
  .agt-rows li {
    display: grid;
    gap: 4px;
    padding: 10px 0;
  }
  .agt-rows li + li {
    border-top: 1px solid var(--lp-line);
  }
  .top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .top strong {
    min-width: 0;
    font-size: 1rem;
    font-weight: 800;
    color: var(--lp-ink);
    overflow-wrap: anywhere;
  }
  .top span {
    flex-shrink: 0;
    font-family: var(--lp-mono);
    font-size: 0.84rem;
    font-weight: 700;
    color: var(--lp-ink);
    white-space: nowrap;
  }
  .bar {
    height: 6px;
    overflow: hidden;
    border-radius: 99px;
    background: var(--lp-paper-2);
  }
  .bar i {
    display: block;
    height: 100%;
    border-radius: 99px;
    background: var(--lp-ink);
  }
  .lines {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin: 0;
    font-size: 0.86rem;
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .lines span:first-child {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .lines span + span {
    flex-shrink: 0;
    font-family: var(--lp-mono);
    font-size: 0.8rem;
    white-space: nowrap;
  }
  .choice {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    margin-top: 4px;
    padding: 3px;
    border-radius: 99px;
    background: var(--lp-paper-2);
  }
  .choice button {
    min-height: 38px;
    border-radius: 99px;
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--lp-ink-soft);
  }
  .choice button.on {
    background: var(--lp-ink);
    color: var(--lp-card);
  }
</style>
