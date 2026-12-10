<script lang="ts">
  // Every job in the field at a glance: a drawing of where the machines went
  // and six facts a card. A card plays its job back. Kept short on purpose.
  import { createEventDispatcher } from "svelte"
  import Icon from "@iconify/svelte"
  import type { OverviewItem } from "$lib/agworld/overview"
  import type { Work } from "$lib/agworld/passes"
  import { forecastIcon } from "$lib/utils/weather"

  export let items: OverviewItem[] = []

  const dispatch = createEventDispatcher<{
    play: string
    report: string
    seen: string
  }>()

  /** The kind of work being looked at: empty for all of it. */
  let kind: Work | "" = ""
  $: kinds = [...new Set(items.map((x) => x.work))].map((work) => ({
    work,
    colour: items.find((x) => x.work === work)?.colour ?? "#64748b",
    count: items.filter((x) => x.work === work).length,
  }))
  $: if (kind && !kinds.some((k) => k.work === kind)) kind = ""
  $: shown = kind ? items.filter((x) => x.work === kind) : items

  /** Tell the screen when a card comes into view, so it reads only those. */
  function seen(node: HTMLElement, id: string) {
    if (typeof IntersectionObserver === "undefined") {
      dispatch("seen", id)
      return {}
    }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      dispatch("seen", id)
      io.disconnect()
    })
    io.observe(node)
    return { destroy: () => io.disconnect() }
  }
</script>

{#if kinds.length > 1}
  <div class="ov-tabs" role="tablist" aria-label="Kind of work">
    <button
      class="ov-tab"
      role="tab"
      aria-selected={!kind}
      class:on={!kind}
      on:click={() => (kind = "")}
    >
      All <b>{items.length}</b>
    </button>
    {#each kinds as k (k.work)}
      <button
        class="ov-tab"
        role="tab"
        aria-selected={kind === k.work}
        class:on={kind === k.work}
        on:click={() => (kind = k.work)}
      >
        <i style="background:{k.colour}"></i>{k.work} <b>{k.count}</b>
      </button>
    {/each}
  </div>
{/if}

{#if !shown.length}
  <p class="ov-none">No jobs to show.</p>
{/if}
<div class="ov-grid">
  {#each shown as it, n (it.id)}
    <div class="ov-card" use:seen={it.id}>
      <button
        class="ov-main"
        on:click={() => dispatch("play", it.id)}
        aria-label="Play back {it.work}, {it.when}"
        title="Play this job back"
      >
        <span class="ov-pic">
          {#if it.sketch}
            <svg
              viewBox="0 0 {it.sketch.size} {it.sketch.size}"
              aria-hidden="true"
            >
              <clipPath id="ov-clip-{n}">
                <path d={it.sketch.field} clip-rule="evenodd" />
              </clipPath>
              <path class="ov-field" d={it.sketch.field} fill-rule="evenodd" />
              <g clip-path="url(#ov-clip-{n})">
                {#each it.sketch.trails as t}
                  <path
                    class="ov-trail"
                    d={t.d}
                    stroke={it.colour}
                    stroke-width={t.width}
                  />
                {/each}
              </g>
              <path class="ov-edge" d={it.sketch.field} />
            </svg>
          {/if}
          <span class="ov-go">
            <Icon icon="solar:play-bold" width="13" height="13" />
          </span>
        </span>
        <span class="ov-text">
          <span class="ov-h">
            <i style="background:{it.colour}"></i><b>{it.work}</b>
          </span>
          <span class="ov-when">{it.when}</span>
          <span class="ov-facts">
            <span class="ov-k">Ground</span>
            <span class="ov-v">
              {it.facts.ground}{#if it.facts.share}<em>
                  · {it.facts.share}</em
                >{/if}
            </span>
            <span class="ov-k">Time</span>
            <span class="ov-v">{it.facts.time}</span>
            <span class="ov-k">Weather</span>
            <span class="ov-v">
              {#if it.facts.weather}
                <span class="ov-sky"
                  >{@html forecastIcon(it.facts.weather.code)}</span
                >{it.facts.weather.text}
              {:else}–{/if}
            </span>
            <span class="ov-k">Operators</span>
            <span class="ov-v">{it.facts.people || "–"}</span>
            <span class="ov-k">Speed</span>
            <span class="ov-v">{it.facts.speed ?? "–"}</span>
            {#if it.inputs}
              <span class="ov-k">Inputs</span>
              <span class="ov-v" title={it.inputs.title}>{it.inputs.text}</span>
            {/if}
          </span>
        </span>
      </button>
      <button class="ov-rep" on:click={() => dispatch("report", it.id)}>
        Report ›
      </button>
    </div>
  {/each}
</div>

<style>
  .ov-tabs {
    display: flex;
    gap: 6px;
    margin-bottom: 12px;
    overflow-x: auto;
  }
  .ov-tab {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 6px;
    padding: 5px 11px;
    border: 1px solid oklch(var(--b3));
    border-radius: 999px;
    font-size: 13px;
    font-weight: 600;
    color: oklch(var(--contrast-content) / 0.7);
  }
  .ov-tab.on {
    border-color: oklch(var(--contrast-content) / 0.7);
    background: oklch(var(--b3));
    color: oklch(var(--contrast-content));
  }
  .ov-tab i,
  .ov-h i {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 2px;
  }
  .ov-tab b {
    font-weight: 600;
    opacity: 0.6;
  }
  .ov-none {
    font-size: 13px;
    opacity: 0.6;
  }

  .ov-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 10px;
  }
  .ov-card {
    position: relative;
    border: 1px solid oklch(var(--b3));
    border-radius: 12px;
    background: oklch(var(--b1) / 0.5);
    overflow: hidden;
  }
  .ov-card:hover {
    border-color: oklch(var(--contrast-content) / 0.5);
  }
  .ov-main {
    display: flex;
    flex-direction: column;
    width: 100%;
    text-align: left;
  }
  .ov-pic {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 1.25;
    background: #111827;
  }
  .ov-pic svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .ov-field {
    fill: #3f3f46;
  }
  .ov-trail {
    fill: none;
    stroke-opacity: 0.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ov-edge {
    fill: none;
    stroke: rgb(255 255 255 / 0.55);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  .ov-go {
    position: absolute;
    right: 8px;
    bottom: 8px;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 999px;
    color: #111827;
    background: rgb(255 255 255 / 0.9);
  }
  .ov-text {
    display: block;
    min-width: 0;
    padding: 8px 10px 10px;
  }
  .ov-h {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
  }
  .ov-when {
    display: block;
    margin-bottom: 6px;
    font-size: 12px;
    opacity: 0.65;
  }
  .ov-facts {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 2px 10px;
    font-size: 12px;
    line-height: 1.45;
  }
  .ov-k {
    opacity: 0.55;
  }
  .ov-v {
    min-width: 0;
    overflow: hidden;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ov-v em {
    margin-left: 3px;
    font-style: normal;
    font-weight: 500;
    opacity: 0.65;
  }
  .ov-sky {
    display: inline-block;
    width: 15px;
    height: 15px;
    margin-right: 4px;
    vertical-align: -3px;
  }
  .ov-sky :global(svg) {
    width: 100%;
    height: 100%;
  }
  .ov-rep {
    position: absolute;
    top: 8px;
    right: 8px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    color: #fff;
    background: rgb(15 23 20 / 0.75);
  }
  .ov-rep:hover {
    background: rgb(15 23 20 / 0.95);
  }

  /* On a phone a card is a row: the drawing beside its facts. */
  @media (max-width: 520px) {
    .ov-grid {
      grid-template-columns: minmax(0, 1fr);
    }
    .ov-main {
      flex-direction: row;
      align-items: stretch;
    }
    .ov-pic {
      flex: none;
      width: 32%;
      aspect-ratio: auto;
      min-height: 132px;
    }
    .ov-text {
      flex: 1;
    }
    .ov-rep {
      color: oklch(var(--contrast-content));
      background: oklch(var(--b3));
    }
    .ov-go {
      right: auto;
      left: 8px;
    }
  }
</style>
