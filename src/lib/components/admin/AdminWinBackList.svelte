<!-- src/lib/components/admin/AdminWinBackList.svelte -->
<!-- Farmers worth getting back in contact with, free or paying. Part of the
     admin Activity tab. -->
<script lang="ts">
  import AdminMonthStrip from "$lib/components/admin/AdminMonthStrip.svelte"
  import AdminStatBadge from "$lib/components/admin/AdminStatBadge.svelte"
  import { MONTH_HEAT, type Farmer } from "$lib/utils/adminFarms"
  import { formatDate } from "$lib/utils/adminFormat"

  export let farmers: Farmer[]
  export let isMobile = false

  const th =
    "whitespace-nowrap border-r border-base-300 px-2 py-1.5 font-medium lg:px-3"
  const td = "border-r border-base-300 px-2 py-1.5 lg:px-3"

  const plural = (n: number, one: string, many = `${one}s`) =>
    `${n.toLocaleString("en-AU")} ${n === 1 ? one : many}`
  const usage = (f: Farmer) =>
    f.daysUsed
      ? `${plural(f.daysUsed, "day")}, peak ${plural(f.peak, "person", "people")}`
      : "No use logged"
  const size = (f: Farmer) =>
    f.paddocks ? `${f.hectares.toLocaleString("en-AU")} ha` : "Nothing mapped"
</script>

{#if isMobile}
  <div
    class="divide-y divide-base-300 overflow-hidden rounded-lg border border-base-300 bg-base-100 text-xs"
  >
    {#each farmers as f (f.id)}
      <div class="space-y-1 px-3 py-2 text-contrast-content/60">
        <div class="flex items-center gap-2">
          <span
            class="min-w-0 flex-1 truncate text-sm font-medium text-contrast-content"
            >{f.name}</span
          >
          <AdminStatBadge
            value={f.paid ? "Paying" : "Free"}
            tone={f.paid ? "success" : "muted"}
          />
        </div>
        <AdminMonthStrip days={f.days} height="h-3" />
        <p>
          Last used {f.lastUsed ? formatDate(f.lastUsed) : "never"} · {usage(f)}
        </p>
        <p>
          {size(f)}{#if f.paddocks}, {plural(f.paddocks, "paddock")}{/if}
          {#if f.phone}
            · <a
              class="text-contrast-content underline underline-offset-2"
              href="tel:{f.phone.replace(/\s/g, '')}">Call {f.phone}</a
            >
          {/if}
        </p>
      </div>
    {/each}
  </div>
{:else}
  <div
    class="overflow-hidden overflow-x-auto rounded-lg border border-base-300 bg-base-100"
  >
    <table class="w-full border-collapse text-left text-xs">
      <thead>
        <tr
          class="border-b-2 border-base-300 bg-base-200/60 text-contrast-content/60"
        >
          <th class={th}>Farmer</th>
          <th class="{th} w-px">Last used</th>
          <th class="{th} w-[34%]">Use by month, since May 2024</th>
          <th class="{th} w-px">Mapped</th>
          <th class="w-px whitespace-nowrap px-2 py-1.5 font-medium lg:px-3"
            >Joined</th
          >
        </tr>
      </thead>
      <tbody>
        {#each farmers as f (f.id)}
          <tr class="border-b border-base-300 last:border-b-0">
            <td class={td}>
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="font-medium text-contrast-content">{f.name}</span>
                <AdminStatBadge
                  value={f.paid ? "Paying" : "Free"}
                  tone={f.paid ? "success" : "muted"}
                />
              </div>
              <div class="text-contrast-content/60">
                {#if f.phone}
                  <a
                    class="whitespace-nowrap tabular-nums text-contrast-content underline underline-offset-2 hover:no-underline"
                    href="tel:{f.phone.replace(/\s/g, '')}"
                    aria-label="Call {f.name} on {f.phone}">{f.phone}</a
                  >
                {:else}
                  {f.accounts.find((a) => a.email)?.email ?? "No phone number"}
                {/if}
              </div>
            </td>
            <td class="{td} whitespace-nowrap text-contrast-content">
              {f.lastUsed ? formatDate(f.lastUsed) : "Never"}
            </td>
            <td class={td}>
              <AdminMonthStrip days={f.days} />
              <div class="mt-0.5 text-contrast-content/60">{usage(f)}</div>
            </td>
            <td class="{td} whitespace-nowrap">
              <div class="text-contrast-content">{size(f)}</div>
              {#if f.paddocks}
                <div class="text-contrast-content/60">
                  {plural(f.paddocks, "paddock")}
                </div>
              {/if}
            </td>
            <td
              class="whitespace-nowrap px-2 py-1.5 text-contrast-content lg:px-3"
            >
              {formatDate(f.joined)}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<div
  class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-contrast-content/60"
>
  <span>Days used in a month:</span>
  {#each MONTH_HEAT as step}
    <span class="flex items-center gap-1">
      <span class="h-2.5 w-2.5 rounded-[2px] {step.class}" aria-hidden="true"
      ></span>{step.label}
    </span>
  {/each}
</div>
