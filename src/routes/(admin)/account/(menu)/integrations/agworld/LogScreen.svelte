<script lang="ts">
  // Screen 6: every call this browser session has made to Agworld. No keys.
  import Icon from "@iconify/svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import { agworldLog, agworldRate, clearAgworldLog } from "$lib/agworld/client"
  import { num } from "$lib/agworld/format"

  export let account: AgworldAccount

  let only: "all" | "failed" | "v2" | "v3" = "all"
  let find = ""
  const setOnly = (id: string) => (only = id as typeof only)

  $: mine = $agworldLog.filter(
    (e) => e.accountId === account.id || e.accountId === "new",
  )
  $: shown = mine.filter(
    (e) =>
      (only === "all" || (only === "failed" ? !e.ok : e.api === only)) &&
      (!find || e.path.toLowerCase().includes(find.toLowerCase())),
  )
  $: failed = mine.filter((e) => !e.ok).length
  $: avg = mine.length
    ? Math.round(mine.reduce((s, e) => s + e.ms, 0) / mine.length)
    : 0
  $: lastMinute = mine.filter(
    (e) => Date.now() - new Date(e.at).getTime() < 60_000,
  ).length

  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString("en-AU", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })

  /** Path and query on separate lines reads better than one long string. */
  function split(path: string): { base: string; query: string[] } {
    const [base, q] = path.split("?")
    return { base, query: q ? q.split("&") : [] }
  }
</script>

<div class="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
  <div class="card-x">
    <p class="label-x">Calls this session</p>
    <p class="text-xl font-bold">{num(mine.length, 0)}</p>
  </div>
  <div class="card-x">
    <p class="label-x">In the last minute</p>
    <p class="text-xl font-bold">{lastMinute}</p>
  </div>
  <div class="card-x">
    <p class="label-x">Refused or failed</p>
    <p class="text-xl font-bold">{failed}</p>
  </div>
  <div class="card-x">
    <p class="label-x">Left this minute</p>
    <p class="text-xl font-bold">
      {$agworldRate.v3.remaining ?? "–"}<span class="muted text-sm font-normal"
        >{$agworldRate.v3.limit ? ` of ${$agworldRate.v3.limit}` : ""}</span
      >
    </p>
  </div>
</div>

<section class="card-x !p-0">
  <div class="flex flex-wrap items-center gap-2 p-3">
    <div class="join">
      {#each [["all", "All"], ["failed", "Failed"], ["v3", "v3"], ["v2", "v2"]] as [id, label] (id)}
        <button
          class="btn join-item btn-sm"
          class:btn-primary={only === id}
          on:click={() => setOnly(id)}>{label}</button
        >
      {/each}
    </div>
    <input
      class="input input-bordered input-sm min-w-0 flex-1"
      placeholder="Find in path, e.g. plans"
      bind:value={find}
    />
    <button class="btn btn-ghost btn-sm" on:click={clearAgworldLog}>
      <Icon icon="solar:trash-bin-minimalistic-bold" width="14" height="14" /> Clear
    </button>
  </div>
  <p class="muted px-4 pb-2 text-xs">
    Every call is a read (GET). Answers already fetched in the last ten minutes
    are reused and not listed again. The log lasts until this browser tab
    closes.
  </p>
  <div class="overflow-x-auto">
    <table class="tbl">
      <thead>
        <tr
          ><th>Time</th><th>Asked for</th><th>Result</th><th class="r">Rows</th
          ><th class="r">Took</th><th class="r">Calls left</th></tr
        >
      </thead>
      <tbody>
        {#each shown.slice(0, 250) as e (e.id)}
          <tr>
            <td class="whitespace-nowrap text-xs">{time(e.at)}</td>
            <td>
              <code class="break-all text-xs">{split(e.path).base}</code>
              {#if split(e.path).query.length}
                <p class="faint break-all text-xs">
                  {split(e.path).query.join("  ")}
                </p>
              {/if}
              {#if e.error}<p class="text-xs text-red-500">{e.error}</p>{/if}
            </td>
            <td
              ><span class="tag {e.ok ? 'ok' : 'no'}"
                >{e.status || "No answer"}</span
              ></td
            >
            <td class="r">
              {e.rows ?? "–"}{#if e.total !== null}<span class="muted">
                  of {num(e.total, 0)}</span
                >{/if}
            </td>
            <td class="r whitespace-nowrap">{e.ms} ms</td>
            <td class="r">{e.remaining ?? "–"}</td>
          </tr>
        {:else}
          <tr
            ><td colspan="6" class="muted"
              >No calls yet. Open another tab and they will appear here.</td
            ></tr
          >
        {/each}
      </tbody>
    </table>
  </div>
  {#if shown.length > 250}
    <p class="muted p-3 text-center text-xs">
      Showing the newest 250 of {shown.length}.
    </p>
  {/if}
</section>
<p class="muted mt-2 text-xs">Average answer time {avg} ms.</p>
