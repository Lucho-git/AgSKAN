<script lang="ts">
  // A job's weather, an hour a column: sky, temperature, wind (and the way
  // it blew from), gusts, humidity, Delta T and rain.
  import { num } from "$lib/agworld/format"
  import { compass, deltaTBand, type Hour } from "$lib/agworld/weather"
  import { forecastIcon, wmoDesc } from "$lib/utils/weather"

  export let hours: Hour[] = []
  /** An hour a row, for a narrow column, in place of an hour a column. */
  export let rows = false

  const dm = (t: number) =>
    new Date(t).toLocaleDateString("en-AU", { day: "numeric", month: "short" })
  const hour = (t: number) =>
    new Date(t)
      .toLocaleTimeString("en-AU", { hour: "numeric" })
      .replace(" ", "")
  const sameDay = (a: number, b: number) =>
    new Date(a).toDateString() === new Date(b).toDateString()
</script>

{#if rows}
  <div class="wh-rows">
    <div class="wh-row wh-top">
      <span>Hour</span>
      <span></span>
      <span>Temp</span>
      <span>Wind km/h</span>
      <span>Gust</span>
      <span>Humid</span>
      <span>Delta T</span>
      <span>mm</span>
    </div>
    {#each hours as h, i (h.t)}
      {#if i > 0 && !sameDay(h.t, hours[i - 1].t)}
        <div class="wh-newday">{dm(h.t)}</div>
      {/if}
      <div class="wh-row">
        <b>{hour(h.t)}</b>
        <span class="wh-ico" title={wmoDesc(h.code ?? -1)}>
          {@html forecastIcon(h.code)}
        </span>
        <strong>{h.temp !== null ? `${Math.round(h.temp)}°` : "–"}</strong>
        <span class="wh-wind">
          {#if h.windDeg !== null}
            <svg
              viewBox="0 0 12 12"
              width="12"
              height="12"
              style="transform:rotate({h.windDeg + 180}deg)"
            >
              <path d="M6 1 L10 10 L6 8 L2 10 Z" fill="currentColor" />
            </svg>
          {/if}
          {h.wind !== null ? Math.round(h.wind) : "–"}
          <small>{compass(h.windDeg)}</small>
        </span>
        <span class="wh-dim">
          {h.gust !== null ? Math.round(h.gust) : ""}
        </span>
        <span class="wh-dim">
          {h.humidity !== null ? `${Math.round(h.humidity)}%` : ""}
        </span>
        <span class="wh-dt {deltaTBand(h.deltaT) ?? ''}">
          {h.deltaT !== null ? num(h.deltaT, 1) : "–"}
        </span>
        <span class="wh-rain" class:wet={(h.rain ?? 0) > 0.05}>
          {(h.rain ?? 0) > 0.05 ? num(h.rain, 1) : "0"}
        </span>
      </div>
    {/each}
  </div>
{:else}
  <div class="wh">
    {#each hours as h, i (h.t)}
      {@const newDay = i === 0 || !sameDay(h.t, hours[i - 1].t)}
      <div class="wh-hour" class:newday={newDay && i > 0}>
        <span class="wh-day">{newDay ? dm(h.t) : ""}</span>
        <b>{hour(h.t)}</b>
        <span class="wh-ico" title={wmoDesc(h.code ?? -1)}>
          {@html forecastIcon(h.code)}
        </span>
        <strong>{h.temp !== null ? `${Math.round(h.temp)}°` : "–"}</strong>
        <span class="wh-wind">
          {#if h.windDeg !== null}
            <svg
              viewBox="0 0 12 12"
              width="10"
              height="10"
              style="transform:rotate({h.windDeg + 180}deg)"
            >
              <path d="M6 1 L10 10 L6 8 L2 10 Z" fill="currentColor" />
            </svg>
          {/if}
          {h.wind !== null ? Math.round(h.wind) : "–"}
        </span>
        <span class="wh-dim">{compass(h.windDeg)}</span>
        <span class="wh-dim">
          {h.gust !== null ? `g ${Math.round(h.gust)}` : ""}
        </span>
        <span class="wh-dim">
          {h.humidity !== null ? `${Math.round(h.humidity)}%` : ""}
        </span>
        <span class="wh-dt {deltaTBand(h.deltaT) ?? ''}">
          {h.deltaT !== null ? num(h.deltaT, 1) : "–"}
        </span>
        <span class="wh-rain" class:wet={(h.rain ?? 0) > 0.05}>
          {(h.rain ?? 0) > 0.05 ? `${num(h.rain, 1)}` : "0"}
        </span>
      </div>
    {/each}
  </div>
{/if}

<style>
  .wh-rows {
    font-size: 13px;
  }
  .wh-row {
    display: grid;
    grid-template-columns: 38px 26px 32px minmax(54px, 1fr) 28px 36px 42px 30px;
    align-items: center;
    gap: 4px;
    padding: 4px 0;
    border-top: 1px solid var(--line, oklch(var(--b3)));
  }
  .wh-top {
    border-top: 0;
    font-size: 10px;
    font-weight: 600;
    opacity: 0.55;
  }
  .wh-row > b {
    font-weight: 600;
    opacity: 0.8;
  }
  .wh-row > strong {
    font-size: 15px;
  }
  .wh-row .wh-wind {
    gap: 4px;
  }
  .wh-row .wh-wind small {
    font-size: 11px;
    font-weight: 400;
    opacity: 0.6;
  }
  .wh-row .wh-dt {
    justify-self: start;
  }
  .wh-newday {
    padding: 8px 0 2px;
    font-size: 11px;
    font-weight: 700;
    opacity: 0.6;
  }

  .wh {
    display: flex;
    padding-bottom: 6px;
    overflow-x: auto;
  }
  .wh-hour {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    width: 46px;
    padding: 0 2px 6px;
    font-size: 11px;
  }
  .wh-hour.newday {
    margin-left: 8px;
    border-left: 1px solid var(--line, oklch(var(--b3)));
  }
  .wh-day {
    height: 14px;
    font-size: 10px;
    font-weight: 700;
    white-space: nowrap;
    opacity: 0.6;
  }
  .wh-hour b {
    font-weight: 600;
    opacity: 0.75;
  }
  .wh-hour strong {
    font-size: 14px;
  }
  .wh-ico {
    display: inline-flex;
  }
  .wh-ico :global(svg) {
    width: 26px;
    height: 26px;
  }
  .wh-wind {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-weight: 600;
  }
  .wh-dim {
    min-height: 1em;
    opacity: 0.6;
  }
  .wh-dt {
    min-width: 30px;
    padding: 0 4px;
    border-radius: 6px;
    font-weight: 700;
    text-align: center;
  }
  .wh-dt.good {
    color: #052e16;
    background: #4ade80;
  }
  .wh-dt.edge {
    color: #422006;
    background: #fbbf24;
  }
  .wh-dt.out {
    color: #fff;
    background: #b91c1c;
  }
  .wh-rain {
    opacity: 0.35;
  }
  .wh-rain.wet {
    font-weight: 700;
    color: #38bdf8;
    opacity: 1;
  }
</style>
