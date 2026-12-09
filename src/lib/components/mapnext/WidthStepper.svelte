<script lang="ts">
  /** How wide a machine works, in metres: a step narrower, a step wider. */
  import { createEventDispatcher } from "svelte"
  import { Minus, Plus } from "lucide-svelte"

  export let swath: number
  /** A smaller one, for a bar that has to stay short. */
  export let small = false

  const dispatch = createEventDispatcher<{ set: number }>()

  function nudge(by: number) {
    const next = Math.min(60, Math.max(2, Math.round(swath + by)))
    if (next !== swath) dispatch("set", next)
  }
</script>

<span class="mn-stepper" class:small>
  <button
    type="button"
    aria-label="Narrower"
    disabled={swath <= 2}
    on:click={() => nudge(-1)}><Minus size={small ? 18 : 20} /></button
  >
  <b>{swath}<small>m</small></b>
  <button
    type="button"
    aria-label="Wider"
    disabled={swath >= 60}
    on:click={() => nudge(1)}><Plus size={small ? 18 : 20} /></button
  >
</span>

<style>
  .mn-stepper {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }
  button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 46px;
    height: 46px;
    border-radius: 50%;
    background: var(--lp-card);
    color: var(--lp-ink);
    box-shadow: 0 0 0 1.5px var(--lp-line);
  }
  button:disabled {
    opacity: 0.4;
  }
  b {
    min-width: 3.4rem;
    font-family: var(--lp-display);
    font-size: 1.7rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1;
    text-align: center;
    font-variant-numeric: tabular-nums;
    color: var(--lp-ink);
  }
  b small {
    margin-left: 2px;
    font-family: var(--lp-mono);
    font-size: 0.7rem;
    font-weight: 500;
    color: var(--lp-ink-faint);
  }
  .small button {
    width: 40px;
    height: 40px;
  }
  .small b {
    min-width: 3rem;
    font-size: 1.45rem;
  }
  button:focus-visible {
    outline: 2px solid var(--lp-accent-text);
    outline-offset: 2px;
  }
</style>
