<script lang="ts">
  // Screen 4: Agworld's fields for a season, on a map, beside AgSKAN's.
  // Shows which line up, which differ in size, and which we do not have.
  import { onMount } from "svelte"
  import Icon from "@iconify/svelte"
  import type { AgworldAccount } from "$lib/api/agworldApi"
  import { loadSeasons, seasonFor, type Season } from "$lib/agworld/jobs"
  import { loadSeasonFields, type SeasonField } from "$lib/agworld/fields"
  import { loadAgskanFields, type AgskanField } from "$lib/agworld/agskan"
  import {
    AREA_TOLERANCE,
    matchFields,
    type FieldMatch,
  } from "$lib/agworld/match"
  import { num } from "$lib/agworld/format"
  import FieldsMap from "./FieldsMap.svelte"

  export let account: AgworldAccount

  type Status = "matched" | "differs" | "missing"
  type Row = SeasonField & {
    status: Status
    agskan: AgskanField | null
    match: FieldMatch | null
  }

  let seasons: Season[] = []
  let seasonId = ""
  let rows: Row[] = []
  let agskanFields: AgskanField[] = []
  let loading = true
  let error = ""
  let noShape = 0
  let filter: "all" | Status | "agskan_only" = "all"
  let selectedId: string | null = null
  let showAgskan = true
  let ticket = 0

  onMount(async () => {
    const [s, f] = await Promise.all([
      loadSeasons(account),
      loadAgskanFields(account.linkedMapId),
    ])
    seasons = s
    agskanFields = f
    seasonId = seasonFor(seasons, null)?.id ?? seasons[0]?.id ?? ""
    load()
  })

  async function load() {
    const season = seasons.find((s) => s.id === seasonId)
    if (!season) {
      loading = false
      return
    }
    const mine = ++ticket
    loading = true
    error = ""
    selectedId = null
    const r = await loadSeasonFields(account, season)
    if (mine !== ticket) return
    loading = false
    if (!r.ok) {
      error = r.error ?? "Could not read fields from Agworld."
      rows = []
      return
    }
    noShape = r.noShape
    const matches = matchFields(
      r.fields.map((f) => ({
        id: f.boundaryId,
        name: f.name,
        boundary: f.boundary,
        areaHa: f.areaHa,
      })),
      agskanFields.map((f) => ({
        id: f.id,
        name: f.name,
        boundary: f.boundary,
        areaHa: f.areaHa,
      })),
    )
    const byId = new Map(matches.map((m) => [m.agworldId, m]))
    const skan = new Map(agskanFields.map((f) => [f.id, f]))
    rows = r.fields.map((f) => {
      const match = byId.get(f.boundaryId) ?? null
      const agskan = match?.agskanId ? (skan.get(match.agskanId) ?? null) : null
      const status: Status = !agskan
        ? "missing"
        : match?.areaDiff !== null &&
            match?.areaDiff !== undefined &&
            Math.abs(match.areaDiff) > AREA_TOLERANCE
          ? "differs"
          : "matched"
      return { ...f, status, agskan, match }
    })
  }

  $: counts = {
    matched: rows.filter((r) => r.status === "matched").length,
    differs: rows.filter((r) => r.status === "differs").length,
    missing: rows.filter((r) => r.status === "missing").length,
  }
  $: usedAgskan = new Set(rows.map((r) => r.agskan?.id).filter(Boolean))
  $: agskanOnly = agskanFields.filter((f) => !usedAgskan.has(f.id))
  $: shown =
    filter === "all" || filter === "agskan_only"
      ? rows
      : rows.filter((r) => r.status === filter)
  $: totalHa = rows.reduce((s, r) => s + (r.areaHa ?? 0), 0)
  $: selected = rows.find((r) => r.boundaryId === selectedId) ?? null

  const STATUS_LABEL: Record<Status, { label: string; tone: string }> = {
    matched: { label: "Matched", tone: "ok" },
    differs: { label: "Area differs", tone: "soon" },
    missing: { label: "Not in AgSKAN", tone: "no" },
  }
</script>

<div class="mb-3 flex flex-wrap items-center gap-2">
  <select
    class="select select-bordered select-sm"
    bind:value={seasonId}
    on:change={load}
    aria-label="Season"
  >
    {#each seasons as s (s.id)}
      <option value={s.id}>Season {s.name}</option>
    {/each}
  </select>
  <div class="join">
    <button
      class="btn join-item btn-sm"
      class:btn-primary={filter === "all"}
      on:click={() => (filter = "all")}
    >
      All {rows.length}
    </button>
    <button
      class="btn join-item btn-sm"
      class:btn-primary={filter === "matched"}
      on:click={() => (filter = "matched")}
    >
      Matched {counts.matched}
    </button>
    <button
      class="btn join-item btn-sm"
      class:btn-primary={filter === "differs"}
      on:click={() => (filter = "differs")}
    >
      Area differs {counts.differs}
    </button>
    <button
      class="btn join-item btn-sm"
      class:btn-primary={filter === "missing"}
      on:click={() => (filter = "missing")}
    >
      Not in AgSKAN {counts.missing}
    </button>
    <button
      class="btn join-item btn-sm"
      class:btn-primary={filter === "agskan_only"}
      on:click={() => (filter = "agskan_only")}
    >
      Only in AgSKAN {agskanOnly.length}
    </button>
  </div>
  <label class="ml-auto flex cursor-pointer items-center gap-1.5 text-xs">
    <input type="checkbox" class="toggle toggle-xs" bind:checked={showAgskan} />
    Show AgSKAN fields
  </label>
</div>

{#if error}<p class="mb-2 text-sm text-red-500">{error}</p>{/if}
{#if !account.linkedMapId}
  <p class="muted mb-2 text-xs">
    This customer is not linked to an AgSKAN map, so there is nothing to compare
    against.
  </p>
{/if}

<div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
  <div class="map-box">
    <FieldsMap
      agworld={shown.map((r) => ({
        id: r.boundaryId,
        name: r.name,
        status: r.status,
        boundary: r.boundary,
      }))}
      agskan={filter === "agskan_only" ? agskanOnly : agskanFields}
      {selectedId}
      showAgskan={showAgskan || filter === "agskan_only"}
      on:pick={(e) => (selectedId = e.detail)}
    />
    {#if loading}
      <div class="map-wait">
        <span class="loading loading-spinner loading-sm"></span> Reading fields from
        Agworld…
      </div>
    {/if}
  </div>

  <section class="card-x !p-0">
    <div class="p-3 pb-2">
      <h2 class="h2-x">
        {filter === "agskan_only"
          ? "AgSKAN fields Agworld does not have"
          : `Agworld fields, season ${seasons.find((s) => s.id === seasonId)?.name ?? ""}`}
      </h2>
      <p class="muted text-xs">
        {#if filter === "agskan_only"}
          {agskanOnly.length} field{agskanOnly.length === 1 ? "" : "s"} on the AgSKAN
          map with no Agworld field on the same ground this season.
        {:else}
          {rows.length} fields, {num(totalHa, 0)} ha. Matched by shape, then by name.
          {#if noShape}{noShape} came without a shape.{/if}
        {/if}
      </p>
    </div>

    {#if selected}
      <div class="detail">
        <div class="flex items-start justify-between gap-2">
          <div>
            <p class="font-bold">{selected.name}</p>
            <p class="muted text-xs">
              {selected.farmName ?? "No farm"} · {selected.crop ??
                "No crop set"}
            </p>
          </div>
          <button
            class="btn btn-ghost btn-xs"
            on:click={() => (selectedId = null)}
            aria-label="Close"
          >
            <Icon icon="solar:close-circle-bold" width="16" height="16" />
          </button>
        </div>
        <dl class="mt-2 grid grid-cols-2 gap-2 text-sm">
          <div>
            <dt class="label-x">Agworld</dt>
            <dd class="font-semibold">
              {selected.areaHa !== null ? `${num(selected.areaHa, 2)} ha` : "–"}
            </dd>
          </div>
          <div>
            <dt class="label-x">AgSKAN</dt>
            <dd class="font-semibold">
              {#if selected.agskan}
                {selected.agskan.name}{selected.agskan.areaHa !== null
                  ? `, ${num(selected.agskan.areaHa, 2)} ha`
                  : ""}
              {:else}
                No field here
              {/if}
            </dd>
          </div>
        </dl>
        {#if selected.match?.areaDiff !== null && selected.match?.areaDiff !== undefined}
          <p class="muted mt-1 text-xs">
            AgSKAN's is {Math.abs(
              Math.round(selected.match.areaDiff * 1000) / 10,
            )}%
            {selected.match.areaDiff >= 0 ? "bigger" : "smaller"}.
            {selected.match.how === "name"
              ? "Matched by name only: the shapes do not overlap."
              : ""}
          </p>
        {/if}
        <p class="faint mt-1 break-all text-xs">{selected.boundaryId}</p>
      </div>
    {/if}

    <div class="list">
      <table class="tbl">
        {#if filter === "agskan_only"}
          <thead><tr><th>AgSKAN field</th><th class="r">Area</th></tr></thead>
          <tbody>
            {#each agskanOnly as f (f.id)}
              <tr
                ><td class="font-semibold">{f.name}</td><td class="r"
                  >{f.areaHa !== null ? `${num(f.areaHa, 1)} ha` : "–"}</td
                ></tr
              >
            {:else}
              <tr
                ><td colspan="2" class="muted"
                  >Every AgSKAN field has an Agworld field.</td
                ></tr
              >
            {/each}
          </tbody>
        {:else}
          <thead>
            <tr
              ><th>Field</th><th>Crop</th><th class="r">Agworld</th><th
                class="r">AgSKAN</th
              ><th>Match</th></tr
            >
          </thead>
          <tbody>
            {#each shown as r (r.boundaryId)}
              <tr
                class="cursor-pointer hover:bg-base-300/40"
                class:sel={selectedId === r.boundaryId}
                on:click={() => (selectedId = r.boundaryId)}
              >
                <td>
                  <p class="font-semibold">{r.name}</p>
                  <p class="muted text-xs">{r.farmName ?? ""}</p>
                </td>
                <td class="text-xs">{r.crop ?? "–"}</td>
                <td class="r whitespace-nowrap"
                  >{r.areaHa !== null ? num(r.areaHa, 1) : "–"}</td
                >
                <td class="r whitespace-nowrap"
                  >{r.agskan?.areaHa !== null && r.agskan?.areaHa !== undefined
                    ? num(r.agskan.areaHa, 1)
                    : "–"}</td
                >
                <td
                  ><span class="tag {STATUS_LABEL[r.status].tone}"
                    >{STATUS_LABEL[r.status].label}</span
                  ></td
                >
              </tr>
            {:else}
              <tr
                ><td colspan="5" class="muted"
                  >{loading ? "Reading…" : "No fields."}</td
                ></tr
              >
            {/each}
          </tbody>
        {/if}
      </table>
    </div>
  </section>
</div>

<style>
  .map-box {
    position: relative;
    height: min(72vh, 720px);
    min-height: 420px;
  }
  .map-wait {
    position: absolute;
    top: 10px;
    left: 10px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 12px;
    color: #fff;
    background: rgb(0 0 0 / 0.7);
  }
  .list {
    max-height: min(60vh, 600px);
    overflow: auto;
  }
  .detail {
    margin: 0 12px 10px;
    padding: 10px 12px;
    border-radius: 10px;
    background: oklch(var(--b1));
    border: 1px solid oklch(var(--b3));
  }
  tr.sel td {
    background: rgb(23 163 74 / 0.08);
  }
</style>
