<!-- src/lib/components/admin/AdminBalanceChart.svelte -->
<!-- Line of the money left at the end of each month, above and below zero.
     Hover, tap or use the arrow keys to read a month; the same numbers are in
     the table underneath. -->
<script lang="ts">
  import { balanceTicks, type MoneyPoint } from "$lib/utils/adminMoney"

  export let starting: number
  export let points: MoneyPoint[]
  export let format: (cents: number) => string
  /** Short amounts for the axis. */
  export let compact: (cents: number) => string
  export let monthTitle: (key: string, short?: boolean) => string
  export let height = 170

  // The line needs room for its dots at the top and bottom.
  const PAD = 6

  let active: number | null = null

  $: values = [starting, ...points.map((p) => p.balance)]
  $: ticks = balanceTicks(Math.min(...values), Math.max(...values))
  $: low = ticks[0]
  $: high = ticks[ticks.length - 1]
  $: y = (cents: number) =>
    PAD + ((high - cents) / (high - low)) * (height - PAD * 2)
  $: x = (i: number) => (i / (values.length - 1)) * 100
  $: zero = y(0)
  $: line = values.map((v, i) => `${x(i)},${y(v)}`).join(" ")
  $: area = `0,${zero} ${line} 100,${zero}`
  $: current = active === null || active === 0 ? null : points[active - 1]
  $: axisWidth = Math.max(...ticks.map((t) => compact(t).length)) + 0.5

  function onKey(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    active = Math.min(
      values.length - 1,
      Math.max(0, (active ?? (step > 0 ? -1 : values.length)) + step),
    )
  }

  function onPointer(event: PointerEvent) {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
    const along = (event.clientX - box.left) / box.width
    active = Math.min(
      values.length - 1,
      Math.max(0, Math.round(along * (values.length - 1))),
    )
  }
</script>

<div class="text-xs">
  <div class="flex gap-2">
    <div
      class="relative flex-shrink-0 text-right tabular-nums text-contrast-content/60"
      style="height:{height}px;width:{axisWidth}ch"
      aria-hidden="true"
    >
      {#each ticks as tick}
        <span
          class="absolute right-0 -translate-y-1/2 leading-none {tick === 0
            ? 'font-semibold text-contrast-content'
            : ''}"
          style="top:{y(tick)}px">{compact(tick)}</span
        >
      {/each}
    </div>

    <div class="min-w-0 flex-1 px-1">
      <!-- svelte-ignore a11y-no-noninteractive-tabindex a11y-no-noninteractive-element-interactions -->
      <div
        class="relative touch-pan-y rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-contrast-content"
        style="height:{height}px"
        role="group"
        tabindex="0"
        aria-label="Money left at the end of each month. Use the left and right arrow keys to read each month."
        on:keydown={onKey}
        on:pointermove={onPointer}
        on:pointerdown={onPointer}
        on:pointerleave={() => (active = null)}
        on:blur={() => (active = null)}
      >
        {#each ticks as tick}
          <span
            class="pointer-events-none absolute inset-x-0 h-px {tick === 0
              ? 'bg-contrast-content/50'
              : 'bg-contrast-content/15'}"
            style="top:{y(tick)}px"
            aria-hidden="true"
          ></span>
        {/each}

        <!-- Drawn twice, so whatever is under zero can be red. -->
        {#each [{ top: 0, size: zero, tone: "text-primary" }, { top: zero, size: height - zero, tone: "text-red-500" }] as half}
          <div
            class="pointer-events-none absolute inset-x-0 overflow-hidden {half.tone}"
            style="top:{half.top}px;height:{half.size}px"
            aria-hidden="true"
          >
            <svg
              class="absolute inset-x-0 w-full"
              style="top:{-half.top}px;height:{height}px"
              viewBox="0 0 100 {height}"
              preserveAspectRatio="none"
            >
              <polygon points={area} fill="currentColor" opacity="0.15" />
              <polyline
                points={line}
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linejoin="round"
                vector-effect="non-scaling-stroke"
              />
            </svg>
          </div>
        {/each}

        {#if active !== null}
          <span
            class="pointer-events-none absolute inset-y-0 w-px bg-contrast-content/40"
            style="left:{x(active)}%"
            aria-hidden="true"
          ></span>
        {/if}
        {#each values as value, i}
          <span
            class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-base-100 {active ===
            i
              ? 'h-3 w-3'
              : 'h-2.5 w-2.5'} {value < 0 ? 'bg-red-500' : 'bg-primary'}"
            style="left:{x(i)}%;top:{y(value)}px"
            aria-hidden="true"
          ></span>
        {/each}

        {#if active !== null}
          <div
            class="pointer-events-none absolute top-0 z-10 w-max max-w-[15rem] rounded-lg border border-base-300 bg-base-200 px-2.5 py-1.5 shadow-lg"
            style="left:{x(active)}%;transform:translateX(-{x(active)}%)"
            role="status"
          >
            {#if current}
              <p class="text-contrast-content/70">
                End of {monthTitle(current.key)}
              </p>
              <p
                class="text-sm font-semibold tabular-nums {current.balance < 0
                  ? 'text-error'
                  : 'text-contrast-content'}"
              >
                {format(current.balance)}
              </p>
              <dl
                class="mt-1 grid grid-cols-[minmax(0,1fr),auto] gap-x-3 border-t border-contrast-content/20 pt-1 [&>dd]:text-right [&>dd]:tabular-nums [&>dd]:text-contrast-content [&>dt]:truncate [&>dt]:text-contrast-content/70"
              >
                <dt>Client payments</dt>
                <dd>{format(current.income)}</dd>
                <dt>SIM cards</dt>
                <dd>{format(-current.sims || 0)}</dd>
                {#each current.expenses as e}
                  <dt>{e.label}</dt>
                  <dd>{format(-e.amount)}</dd>
                {/each}
              </dl>
            {:else}
              <p class="text-contrast-content/70">Starting amount</p>
              <p
                class="text-sm font-semibold tabular-nums {starting < 0
                  ? 'text-error'
                  : 'text-contrast-content'}"
              >
                {format(starting)}
              </p>
            {/if}
          </div>
        {/if}
      </div>

      <div
        class="relative mt-1 h-4 text-[10px] text-contrast-content/60 sm:text-[11px]"
        aria-hidden="true"
      >
        {#each values as _, i}
          <span
            class="absolute whitespace-nowrap {i === 0
              ? ''
              : i === values.length - 1
                ? '-translate-x-full'
                : '-translate-x-1/2'} {i % 2 ? 'hidden sm:inline' : ''}"
            style="left:{x(i)}%"
            >{i ? monthTitle(points[i - 1].key, true) : "Now"}</span
          >
        {/each}
      </div>
    </div>
  </div>

  <details class="mt-2">
    <summary
      class="inline cursor-pointer text-contrast-content/60 hover:text-contrast-content"
      >Show as a table</summary
    >
    <div class="mt-2 max-h-64 overflow-auto">
      <table
        class="w-full text-left [&_td:not(:first-child)]:text-right [&_td]:whitespace-nowrap [&_td]:py-1 [&_td]:pr-3 [&_td]:tabular-nums [&_th:not(:first-child)]:text-right [&_th]:py-1 [&_th]:pr-3 [&_th]:font-medium"
      >
        <thead class="text-contrast-content/60">
          <tr>
            <th>Month</th>
            <th>Client payments</th>
            <th>SIM cards</th>
            <th>Your expenses</th>
            <th>Left at the end</th>
          </tr>
        </thead>
        <tbody class="text-contrast-content">
          {#each points as p (p.key)}
            <tr class="border-t border-base-300">
              <td>{monthTitle(p.key)}</td>
              <td>{format(p.income)}</td>
              <td>{format(-p.sims || 0)}</td>
              <td
                >{format(
                  -p.expenses.reduce((sum, e) => sum + e.amount, 0) || 0,
                )}</td
              >
              <td class={p.balance < 0 ? "text-error" : ""}
                >{format(p.balance)}</td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </details>
</div>
