<!-- src/lib/components/admin/AdminColumnChart.svelte -->
<!-- Small column chart for the admin tabs. Hover, tap or use the arrow keys to
     read a column; the same numbers are in the table underneath. -->
<script lang="ts">
  import { niceTicks, type ChartColumn } from "$lib/utils/adminChart"

  export let label: string
  /** Bottom segment first. */
  export let series: { name: string; class: string }[]
  export let columns: ChartColumn[]
  /** What the cost below the line is. Leave out for none. */
  export let costs: { name: string; class: string } | null = null
  export let format: (value: number) => string = (n) =>
    n.toLocaleString("en-AU")
  export let columnHeading = "Month"
  /** Leave the axis off when every column carries its own cap label. */
  export let axis = true
  /** Names under the plot covering a run of columns. */
  export let bands: { label: string; from: number; to: number }[] = []
  export let height = 120

  let active: number | null = null

  const total = (c: ChartColumn) => c.values.reduce((sum, v) => sum + v, 0)

  $: peak = Math.max(1, ...columns.map(total))
  $: ticks = axis ? niceTicks(peak) : []
  $: top = axis ? ticks[ticks.length - 1] : peak
  $: dip = costs ? Math.max(0, ...columns.map((c) => c.cost ?? 0)) : 0
  $: scale = (height - (axis ? 4 : 18)) / (top + dip)
  // How far the zero line sits above the bottom.
  $: base = dip ? Math.max(3, dip * scale) : 0
  $: current = active === null ? null : columns[active]
  // Keeps the tooltip inside the chart at both ends.
  $: tipShift =
    active === null ? 0 : (active / Math.max(1, columns.length - 1)) * 100

  function onKey(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    active = Math.min(
      columns.length - 1,
      Math.max(0, (active ?? columns.length) + step),
    )
  }
</script>

<div class="text-xs">
  {#if series.length > 1 || costs}
    <ul class="mb-2 flex flex-wrap gap-x-4 gap-y-1">
      {#each costs ? [...series, costs] : series as s}
        <li class="flex items-center gap-1.5 text-contrast-content/70">
          <span class="h-2.5 w-2.5 rounded-sm {s.class}" aria-hidden="true"
          ></span>{s.name}
        </li>
      {/each}
    </ul>
  {/if}

  <div class="flex gap-2">
    {#if axis}
      <div
        class="relative flex-shrink-0 text-right tabular-nums text-contrast-content/60"
        style="height:{height}px;width:{Math.max(
          ...ticks.map((t) => format(t).length),
        ) + 0.5}ch"
        aria-hidden="true"
      >
        {#each ticks as tick}
          <span
            class="absolute right-0 translate-y-1/2 leading-none"
            style="bottom:{base + tick * scale}px">{format(tick)}</span
          >
        {/each}
      </div>
    {/if}

    <div class="min-w-0 flex-1">
      <!-- svelte-ignore a11y-no-noninteractive-tabindex a11y-no-noninteractive-element-interactions -->
      <div
        class="relative flex items-end rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-contrast-content"
        style="height:{height}px"
        role="group"
        tabindex="0"
        aria-label="{label}. Use the left and right arrow keys to read each column."
        on:keydown={onKey}
        on:pointerleave={() => (active = null)}
        on:blur={() => (active = null)}
      >
        {#each ticks as tick}
          <span
            class="pointer-events-none absolute inset-x-0 h-px bg-contrast-content/15"
            style="bottom:{base + tick * scale}px"
            aria-hidden="true"
          ></span>
        {/each}
        {#each columns as column, i}
          <div
            class="relative flex h-full min-w-0 flex-1 flex-col items-center justify-end px-px"
            style="padding-bottom:{base}px"
            on:pointerenter={() => (active = i)}
            aria-hidden="true"
          >
            {#if column.cap}
              <span
                class="mb-0.5 whitespace-nowrap text-[9px] leading-none tracking-tighter text-contrast-content sm:text-[11px] sm:tracking-normal"
                >{column.cap}</span
              >
            {/if}
            <span
              class="flex w-full max-w-[24px] flex-col-reverse gap-0.5 {active ===
              i
                ? 'brightness-125'
                : ''}"
            >
              {#each column.values as value, s}
                {#if value > 0}
                  <span
                    class="w-full {series[s].class} {column.values
                      .slice(s + 1)
                      .some((v) => v > 0)
                      ? ''
                      : 'rounded-t'}"
                    style="height:{Math.max(2, value * scale)}px"
                  ></span>
                {/if}
              {/each}
            </span>
            {#if costs && column.cost}
              <span
                class="absolute inset-x-px bottom-0 flex justify-center"
                style="height:{base}px"
              >
                <span
                  class="mt-px w-full max-w-[24px] rounded-b {costs.class} {active ===
                  i
                    ? 'brightness-125'
                    : ''}"
                  style="height:{Math.max(2, column.cost * scale - 1)}px"
                ></span>
              </span>
            {/if}
          </div>
        {/each}
        <span
          class="pointer-events-none absolute inset-x-0 h-px bg-contrast-content/30"
          style="bottom:{base}px"
          aria-hidden="true"
        ></span>

        {#if current && active !== null}
          <div
            class="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded-lg border border-base-300 bg-base-200 px-2.5 py-1.5 shadow-lg"
            style="left:{((active + 0.5) / columns.length) *
              100}%;transform:translateX(-{tipShift}%)"
            role="status"
          >
            <p class="text-contrast-content/70">{current.title}</p>
            {#each current.values as value, s}
              {#if series.length === 1 || value > 0}
                <p class="flex items-center gap-1.5">
                  <span
                    class="h-0.5 w-3 rounded-full {series[s].class}"
                    aria-hidden="true"
                  ></span>
                  <span class="font-semibold tabular-nums text-contrast-content"
                    >{format(value)}</span
                  >
                  <span class="text-contrast-content/70">{series[s].name}</span>
                </p>
              {/if}
            {/each}
            {#if costs && current.cost}
              <p class="flex items-center gap-1.5">
                <span
                  class="h-0.5 w-3 rounded-full {costs.class}"
                  aria-hidden="true"
                ></span>
                <span class="font-semibold tabular-nums text-contrast-content"
                  >{format(-current.cost)}</span
                >
                <span class="text-contrast-content/70">{costs.name}</span>
              </p>
              <p class="mt-1 border-t border-contrast-content/20 pt-1">
                <span class="font-semibold tabular-nums text-contrast-content"
                  >{format(total(current) - current.cost)}</span
                >
                <span class="text-contrast-content/70">left over</span>
              </p>
            {/if}
            {#if current.note}
              <p class="text-contrast-content/70">{current.note}</p>
            {/if}
          </div>
        {/if}
      </div>

      <div class="mt-1 flex text-contrast-content/60" aria-hidden="true">
        {#each columns as column}
          <span
            class="min-w-0 flex-1 whitespace-nowrap text-[10px] sm:text-[11px] {axis
              ? 'text-left'
              : 'text-center'}">{column.label}</span
          >
        {/each}
      </div>
      {#if bands.length}
        <div class="relative mt-1 h-5">
          {#each bands as band}
            <span
              class="absolute truncate border-t border-contrast-content/40 pt-0.5 text-center text-[10px] text-contrast-content/70 sm:text-[11px]"
              style="left:{(band.from / columns.length) *
                100}%;width:{((band.to - band.from + 1) / columns.length) *
                100}%">{band.label}</span
            >
          {/each}
        </div>
      {/if}
    </div>
  </div>

  <details class="mt-2">
    <summary
      class="inline cursor-pointer text-contrast-content/60 hover:text-contrast-content"
      >Show as a table</summary
    >
    <div class="mt-2 max-h-64 overflow-auto">
      <table class="w-full text-left">
        <thead class="text-contrast-content/60">
          <tr>
            <th class="py-1 pr-3 font-medium">{columnHeading}</th>
            {#each series as s}
              <th class="py-1 pr-3 text-right font-medium">{s.name}</th>
            {/each}
            {#if costs}
              <th class="py-1 pr-3 text-right font-medium">{costs.name}</th>
              <th class="py-1 pr-3 text-right font-medium">Left over</th>
            {/if}
            <th class="py-1 font-medium"><span class="sr-only">Notes</span></th>
          </tr>
        </thead>
        <tbody>
          {#each columns as column}
            <tr class="border-t border-base-300 text-contrast-content">
              <td class="py-1 pr-3">{column.title}</td>
              {#each column.values as value}
                <td class="py-1 pr-3 text-right tabular-nums"
                  >{format(value)}</td
                >
              {/each}
              {#if costs}
                <td class="py-1 pr-3 text-right tabular-nums"
                  >{format(-(column.cost ?? 0) || 0)}</td
                >
                <td class="py-1 pr-3 text-right tabular-nums"
                  >{format(total(column) - (column.cost ?? 0))}</td
                >
              {/if}
              <td class="py-1 text-contrast-content/60">{column.note ?? ""}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </details>
</div>
