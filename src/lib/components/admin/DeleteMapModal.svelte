<!-- src/lib/components/admin/DeleteMapModal.svelte -->
<script lang="ts">
  // Confirm deleting one empty farm map by typing its name.
  import Icon from "@iconify/svelte"
  import { X } from "lucide-svelte"
  import { adminFarmsApi, type FarmMap } from "$lib/api/adminFarmsApi"

  export let map: FarmMap
  export let ownerName: string
  export let onClose: () => void
  export let onDeleted: () => void

  let typed = ""
  let deleting = false
  let error = ""

  $: name = map.name?.trim() || "Unnamed map"
  $: matches = typed.trim().toLowerCase() === name.toLowerCase()

  function close() {
    if (!deleting) onClose()
  }

  async function remove() {
    if (!matches || deleting) return
    deleting = true
    error = ""
    try {
      await adminFarmsApi.deleteEmptyMap(map)
      onDeleted()
    } catch (err: any) {
      error = err?.message || "Could not delete the map"
    } finally {
      deleting = false
    }
  }

  const focus = (node: HTMLElement) => node.focus()
</script>

<svelte:window on:keydown={(e) => e.key === "Escape" && close()} />

<!-- svelte-ignore a11y-click-events-have-key-events a11y-no-static-element-interactions -->
<div
  class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 font-inter backdrop-blur-sm"
  on:click|self={close}
>
  <form
    class="w-full max-w-md overflow-hidden rounded-2xl bg-base-100 shadow-2xl"
    role="dialog"
    aria-modal="true"
    aria-labelledby="delete-map-title"
    on:submit|preventDefault={remove}
  >
    <div class="flex items-center justify-between px-5 py-4">
      <div class="flex items-center gap-3">
        <div
          class="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-error/15"
        >
          <Icon
            icon="solar:trash-bin-trash-bold-duotone"
            width="18"
            height="18"
            class="text-error"
          />
        </div>
        <h4
          id="delete-map-title"
          class="text-base font-semibold text-contrast-content"
        >
          Delete this empty map?
        </h4>
      </div>
      <button
        type="button"
        class="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full transition-colors hover:bg-base-200"
        on:click={close}
        disabled={deleting}
        aria-label="Close"
      >
        <X class="h-4 w-4 text-contrast-content/60" />
      </button>
    </div>

    <div class="space-y-4 border-y border-base-300 px-5 py-4 text-sm">
      <p class="text-contrast-content/80">
        <span class="font-medium text-contrast-content">{name}</span> belongs to
        {ownerName}. It has nothing on it and nobody is using it. Its join code
        and settings go too, and it can't be brought back.
      </p>
      <div>
        <label
          for="delete-map-name"
          class="mb-1 block font-medium text-contrast-content"
          >Type "{name}" to confirm</label
        >
        <input
          id="delete-map-name"
          class="input input-sm w-full border-base-300 bg-base-100 text-sm"
          autocomplete="off"
          bind:value={typed}
          disabled={deleting}
          use:focus
        />
      </div>
      {#if error}
        <p class="text-error" role="alert">{error}</p>
      {/if}
    </div>

    <div class="flex justify-end gap-2 px-5 py-3">
      <button
        type="button"
        class="rounded-lg px-4 py-2 text-sm font-medium text-contrast-content/70 transition-colors hover:bg-base-200"
        on:click={close}
        disabled={deleting}>Cancel</button
      >
      <button
        type="submit"
        class="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
        disabled={!matches || deleting}
      >
        {deleting ? "Deleting..." : "Delete map"}
      </button>
    </div>
  </form>
</div>
