<script lang="ts">
  /**
   * One Agworld job, opened from the Jobs tool: where it is, what goes on
   * and at what rate, when it is due, and who has it. Read from Agworld;
   * taking it or giving it to someone is kept in AgSKAN (the page does it).
   */
  import { createEventDispatcher } from "svelte"
  import { ArrowLeft, LoaderCircle, UserRound } from "lucide-svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import type { FieldLinks } from "$lib/agworld/agskan"
  import { isDemoId } from "$lib/agworld/demoSeason"
  import { JOB_KINDS, STATUS, fmtDate, num, qty } from "$lib/agworld/format"
  import {
    canChange,
    dueWords,
    holderWords,
    holding,
    type JobClaim,
  } from "$lib/agworld/jobClaims"
  import { loadJob, type JobFull } from "$lib/agworld/jobs"
  import type { CrewRow } from "./liveEngine"
  import type { ClaimedJob } from "./liveData"

  export let account: AgworldAccount
  export let id: string
  export let claim: JobClaim | null = null
  /** This person's id. */
  export let me: string
  /** The farm's owner can move any job on. */
  export let owner = false
  /** Looking on only. */
  export let guest = false
  export let crew: CrewRow[] = []
  /** Agworld's fields lined up with the map's paddocks. */
  export let links: FieldLinks | null = null
  /** A change is being saved. */
  export let busy = false

  const dispatch = createEventDispatcher<{
    back: void
    take: ClaimedJob
    give: { job: ClaimedJob; to: { id: string; name: string } }
    accept: string
    release: string
    /** Show one of the job's paddocks on the map (the map's own id). */
    look: string
  }>()

  let job: JobFull | null = null
  let state: "wait" | "ok" | "fail" = "wait"
  let loadedFor = ""
  let giving = false

  $: if (id && loadedFor !== id) load(id)
  async function load(jobId: string) {
    loadedFor = jobId
    state = "wait"
    job = null
    giving = false
    const full = await loadJob(account, jobId)
    if (loadedFor !== jobId) return
    job = full
    state = full ? "ok" : "fail"
  }

  $: demo = isDemoId(id)
  $: mine = holding(claim, me)
  $: words = holderWords(claim, me)
  $: free = !guest && canChange(claim, me, owner)
  $: due = job ? dueWords(job.row.dueAt) : null
  $: status = job ? (STATUS[job.row.status]?.label ?? "") : ""
  $: people = crew.filter((person) => !person.guest && !person.me)
  $: area = job
    ? job.area
      ? qty(job.area, 1)
      : `${num(
          job.fields.reduce((sum, f) => sum + (f.area ?? 0), 0),
          1,
        )} ha`
    : ""

  const LINE = { product: "", seeding: "Seed", operation: "Operation" }

  const first = (name: string | null | undefined) =>
    (name ?? "").trim().split(/\s+/)[0] || "someone"

  function asClaimed(full: JobFull): ClaimedJob {
    return {
      id: full.row.id,
      name: full.row.name,
      kind: full.row.kind === "work_order" ? "work_order" : "plan",
      dueAt: full.row.dueAt,
    }
  }

  /** The map's paddock for one of the job's fields, if the two line up. */
  function paddockOf(boundaryId: string | null): string | null {
    if (!boundaryId || !links) return null
    return (
      links.list.find((link) => link.boundaryId === boundaryId)
        ?.agskanFieldId ?? null
    )
  }
</script>

<div class="agj-view">
  <button type="button" class="agj-back" on:click={() => dispatch("back")}>
    <ArrowLeft size={17} /> All jobs
  </button>

  {#if state === "wait"}
    <p class="mn-empty agj-wait">
      <LoaderCircle size={17} /> Reading the job from Agworld
    </p>
  {:else if state === "fail" || !job}
    <p class="mn-empty">
      Couldn't read this job from Agworld.
      <button type="button" class="mn-text-button" on:click={() => load(id)}>
        Try again
      </button>
    </p>
  {:else}
    <header class="agj-head">
      <p class="agj-tags">
        <span>{JOB_KINDS[job.row.kind].label}</span>
        {#if status}<span>{status}</span>{/if}
        {#if demo}<span class="demo">Demo</span>{/if}
      </p>
      <h3>{job.row.name}</h3>
      <dl class="agj-facts">
        <div>
          <dt>Due</dt>
          <dd class:late={due?.late}>
            {job.row.dueAt ? fmtDate(job.row.dueAt) : "No date"}
          </dd>
        </div>
        <div>
          <dt>Area</dt>
          <dd>{area}</dd>
        </div>
        <div>
          <dt>Paddocks</dt>
          <dd>{job.fields.length}</dd>
        </div>
      </dl>
      {#if words}
        <p
          class="agj-holder"
          class:mine={mine === "mine" || mine === "offered"}
        >
          <UserRound size={16} />
          {words}
          {#if claim?.givenBy !== claim?.holderId && claim?.givenByName}
            <small
              >· from {claim.givenBy === me
                ? "you"
                : first(claim.givenByName)}</small
            >
          {/if}
        </p>
      {/if}
    </header>

    <section class="mn-section">
      <p class="lp-eyebrow">Paddocks</p>
      <ul class="agj-list">
        {#each job.fields as field (field.id)}
          {@const paddock = paddockOf(field.boundaryId)}
          <li>
            {#if paddock}
              <button
                type="button"
                title="Show on the map"
                on:click={() => dispatch("look", paddock)}
              >
                <strong>{field.name}</strong>
                <span
                  >{field.area !== null ? `${num(field.area, 1)} ha` : ""}</span
                >
              </button>
            {:else}
              <div>
                <strong>{field.name}</strong>
                <span
                  >{field.area !== null ? `${num(field.area, 1)} ha` : ""}</span
                >
              </div>
            {/if}
          </li>
        {:else}
          <li><div><span>No paddock on this job</span></div></li>
        {/each}
      </ul>
    </section>

    <section class="mn-section">
      <p class="lp-eyebrow">What goes on</p>
      <ul class="agj-list">
        {#each job.lines as line (line.id)}
          <li>
            <div>
              <strong>
                {line.name}
                {#if LINE[line.kind]}<small>{LINE[line.kind]}</small>{/if}
              </strong>
              <span>
                {line.rate ? qty(line.rate, 3) : ""}
                {#if line.total}<small>{qty(line.total, 1)} in all</small>{/if}
              </span>
            </div>
          </li>
        {:else}
          <li><div><span>Nothing listed</span></div></li>
        {/each}
      </ul>
      {#if job.missing > 0}
        <p class="agj-note">
          {job.missing} line{job.missing > 1 ? "s" : ""} couldn't be read just now.
        </p>
      {/if}
    </section>

    {#if job.spray.length || job.operators.length || job.assets.length}
      <section class="mn-section">
        <p class="lp-eyebrow">Set-up</p>
        <dl class="agj-pairs">
          {#each job.spray as item (item.label)}
            <div>
              <dt>{item.label}</dt>
              <dd>{qty(item.value)}</dd>
            </div>
          {/each}
          {#if job.operators.length}
            <div>
              <dt>Operator</dt>
              <dd>{job.operators.map((o) => o.name).join(", ")}</dd>
            </div>
          {/if}
          {#if job.assets.length}
            <div>
              <dt>Machine</dt>
              <dd>{job.assets.map((o) => o.name).join(", ")}</dd>
            </div>
          {/if}
        </dl>
      </section>
    {/if}

    {#if job.comments}
      <section class="mn-section">
        <p class="lp-eyebrow">Notes</p>
        <p class="agj-comments">{job.comments}</p>
      </section>
    {/if}

    {#if !guest}
      <footer class="agj-foot">
        {#if giving}
          <p class="lp-eyebrow">Give it to</p>
          <ul class="agj-crew">
            {#each people as person (person.id)}
              <li>
                <button
                  type="button"
                  disabled={busy || claim?.holderId === person.id}
                  on:click={() => {
                    if (!job) return
                    giving = false
                    dispatch("give", {
                      job: asClaimed(job),
                      to: { id: person.id, name: person.name },
                    })
                  }}
                >
                  <strong>{person.name}</strong>
                  {#if person.driver && person.driver !== person.name}
                    <span>{person.driver}</span>
                  {/if}
                </button>
              </li>
            {:else}
              <li class="none">Nobody else is on this farm's map yet.</li>
            {/each}
          </ul>
          <div class="row">
            <button
              type="button"
              class="lp-btn"
              on:click={() => (giving = false)}
            >
              Never mind
            </button>
          </div>
        {:else if !free}
          <p class="agj-note">
            {words}. Only they, whoever gave it, or the farm's owner can change
            that.
          </p>
        {:else}
          <div class="row">
            {#if mine === "offered"}
              <button
                type="button"
                class="lp-btn lp-btn-primary"
                disabled={busy}
                on:click={() => dispatch("accept", id)}
              >
                Accept
              </button>
            {:else if mine !== "mine"}
              <button
                type="button"
                class="lp-btn lp-btn-primary"
                disabled={busy}
                on:click={() => job && dispatch("take", asClaimed(job))}
              >
                Take it
              </button>
            {/if}
            <button
              type="button"
              class="lp-btn"
              class:lp-btn-primary={mine === "mine"}
              disabled={busy}
              on:click={() => (giving = true)}
            >
              Give to…
            </button>
            {#if mine !== "free"}
              <button
                type="button"
                class="lp-btn"
                disabled={busy}
                on:click={() => dispatch("release", id)}
              >
                Hand back
              </button>
            {/if}
          </div>
        {/if}
      </footer>
    {/if}
  {/if}
</div>

<style>
  .agj-view {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    gap: 0.9rem;
  }
  .agj-back {
    display: inline-flex;
    align-items: center;
    align-self: flex-start;
    gap: 6px;
    min-height: 40px;
    padding: 0 12px 0 8px;
    border: 1.5px solid var(--lp-line);
    border-radius: 99px;
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--lp-ink);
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
  .agj-head {
    display: grid;
    gap: 8px;
  }
  .agj-head h3 {
    margin: 0;
    font-size: 1.2rem;
    font-weight: 800;
    line-height: 1.2;
    color: var(--lp-ink);
    overflow-wrap: anywhere;
  }
  .agj-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin: 0;
  }
  .agj-tags span {
    padding: 2px 8px;
    border: 1.5px solid var(--lp-line);
    border-radius: 99px;
    font-family: var(--lp-mono);
    font-size: 0.68rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--lp-ink-soft);
    text-transform: uppercase;
  }
  .agj-tags .demo {
    border-color: var(--lp-ink);
    background: var(--lp-yellow);
    color: #15261c;
  }
  .agj-facts {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    margin: 0;
  }
  .agj-facts div {
    padding: 7px 9px;
    border: 1.5px solid var(--lp-line);
    border-radius: 12px;
    background: var(--lp-card);
  }
  .agj-facts dt {
    font-family: var(--lp-mono);
    font-size: 0.64rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--lp-ink-soft);
    text-transform: uppercase;
  }
  .agj-facts dd {
    margin: 0;
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.2;
    color: var(--lp-ink);
  }
  .agj-facts dd.late {
    color: var(--lp-rust);
  }
  .agj-holder {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 0.92rem;
    font-weight: 700;
    color: var(--lp-ink);
  }
  .agj-holder small {
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .agj-list,
  .agj-crew {
    display: grid;
    gap: 0;
    margin: 0;
    padding: 0;
    overflow: hidden;
    border: 1.5px solid var(--lp-line);
    border-radius: 14px;
    background: var(--lp-card);
    list-style: none;
  }
  .agj-list li + li,
  .agj-crew li + li {
    border-top: 1px solid var(--lp-line);
  }
  .agj-list li > *,
  .agj-crew button {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 9px 11px;
    color: var(--lp-ink);
    text-align: left;
  }
  .agj-list strong,
  .agj-crew strong {
    min-width: 0;
    font-size: 0.95rem;
    font-weight: 700;
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  .agj-list span,
  .agj-crew span {
    display: grid;
    flex-shrink: 0;
    justify-items: end;
    font-size: 0.88rem;
    font-weight: 700;
    color: var(--lp-ink);
    text-align: right;
  }
  .agj-list small {
    font-size: 0.74rem;
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .agj-list strong small {
    margin-left: 4px;
  }
  .agj-list button:hover,
  .agj-crew button:hover {
    background: var(--lp-paper);
  }
  .agj-crew {
    max-height: 38vh;
    overflow-y: auto;
  }
  .agj-crew button:disabled {
    opacity: 0.5;
  }
  .agj-crew span {
    font-weight: 600;
    color: var(--lp-ink-soft);
  }
  .agj-crew .none {
    padding: 11px;
    font-size: 0.9rem;
    color: var(--lp-ink-soft);
  }
  .agj-pairs {
    display: grid;
    gap: 0;
    margin: 0;
  }
  .agj-pairs div {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 5px 2px;
    font-size: 0.9rem;
  }
  .agj-pairs div + div {
    border-top: 1px solid var(--lp-line);
  }
  .agj-pairs dt {
    color: var(--lp-ink-soft);
  }
  .agj-pairs dd {
    margin: 0;
    font-weight: 700;
    color: var(--lp-ink);
    text-align: right;
  }
  .agj-comments,
  .agj-note {
    margin: 0;
    font-size: 0.9rem;
    line-height: 1.4;
    color: var(--lp-ink-soft);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  /* What can be done with the job stays at the foot while the rest scrolls. */
  .agj-foot {
    position: sticky;
    bottom: -16px;
    z-index: 2;
    display: grid;
    gap: 8px;
    margin: auto calc(-1 * var(--pad, 14px)) -16px;
    padding: 10px var(--pad, 14px) max(12px, env(safe-area-inset-bottom));
    background: var(--mn-ground, var(--lp-paper));
    box-shadow: 0 -1px 0 var(--mn-hair, var(--lp-line));
  }
  .agj-foot .row {
    display: flex;
    gap: 8px;
  }
  .agj-foot .lp-btn {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    min-height: 3rem;
    padding-inline: 0.6rem;
    white-space: nowrap;
  }
  .agj-foot .lp-eyebrow {
    margin: 0;
  }
</style>
