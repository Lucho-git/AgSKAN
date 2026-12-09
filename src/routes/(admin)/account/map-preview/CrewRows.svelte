<script lang="ts">
  /**
   * The crew, a short row each: two lines beside a small picture of the
   * machine, so a phone shows a good many at once. An account is usually a
   * machine ("H3", "Wheels") that people take turns in, so the name is
   * whoever is in it now (the driver they picked), when that is known, with
   * the account's name small after it; the kind of machine is under it.
   *
   * At the top right is how they stand, as the current viewer lays it out:
   * a dot and their speed (green and beating while a trail is being laid,
   * blue while they are on the map), or, for someone who isn't on the map,
   * a grey dot and how long since they were ("3h"). The job they are on is
   * under that. Your own machine is first, with who is driving to change and
   * Home beside it. Tapping a row finds them on the map; the button beside
   * it opens their messages.
   *
   * Whoever is on the map now (or laying a trail) sits on a light blue
   * shade. The list keeps a steady order (the engine decides it) so rows
   * don't jump about.
   */
  import { createEventDispatcher } from "svelte"
  import { Home, MessageCircle, UserPlus, UserRound } from "lucide-svelte"
  import vehicles from "$lib/vehicles"
  import { formatSince } from "$lib/components/mapnext/format"
  import type { CrewRow } from "./liveEngine"

  export let crew: CrewRow[] = []
  /** The viewer's own row, once they are on the map. */
  export let self: CrewRow | null = null
  /** Who the viewer is driving as, if they have picked. */
  export let selfDriver = ""
  /** Messages not yet opened, by who sent them. */
  export let unreadBy: Record<string, number> = {}
  /** Leave out anyone not heard from in ten days. */
  export let hideStale = false
  /** Offer an "Invite" row at the end. */
  export let canInvite = false
  /** Offer, on your own row, to change who is driving. */
  export let canDrive = false

  const dispatch = createEventDispatcher<{
    look: string
    message: string
    invite: void
    /** Back to the view the map opens on. */
    home: void
    /** Change who is driving (the names menu). */
    driver: void
  }>()

  const STALE = 10 * 86_400_000
  $: stale = crew.filter(
    (person) =>
      !person.online && (!person.seen || Date.now() - person.seen > STALE),
  )
  $: shown = hideStale ? crew.filter((person) => !stale.includes(person)) : crew
  $: rows = self ? [self, ...shown] : shown

  /**
   * The two names on a row: `head` beside the machine, `over` on top of it.
   * With a driver known that is the driver and the account; otherwise just
   * the account. (An account named for its own driver, "Mick Harris" driven
   * by "Mick", is said once.)
   */
  $: named = (person: CrewRow) => {
    const account = person.name.trim()
    const driver = (person.me ? selfDriver : (person.driver ?? "")).trim()
    const a = account.toLowerCase()
    const d = driver.toLowerCase()
    return driver && !a.startsWith(d) && !d.startsWith(a)
      ? { head: driver, over: account }
      : { head: account, over: "" }
  }

  /**
   * The dot at a row's top right and what is beside it: the speed for
   * someone on the map, how long since for someone who isn't ("3h": a row
   * has no room for more without cutting names short). `word` is what the
   * dot's colour says, for whoever can't see it, and on its title.
   */
  function state(person: CrewRow) {
    const pace = `${Math.round(person.speed)} km/h`
    if (person.trailing)
      return { tone: "trailing", word: "Trailing", label: pace }
    if (person.online) return { tone: "online", word: "Online", label: pace }
    if (!person.seen)
      return { tone: "away", word: "Not seen yet", label: "Never" }
    return { tone: "away", word: "Stopped", label: formatSince(person.seen) }
  }
</script>

<ul class="mn-crew">
  {#if !self}
    <!-- (Not on the map yet: Home still has a row.) -->
    <li>
      <button type="button" class="invite" on:click={() => dispatch("home")}>
        <span class="art"><Home size={19} /></span>
        <span class="who">
          <strong>Home</strong>
          <span class="doing">Back to the farm</span>
        </span>
      </button>
    </li>
  {/if}
  {#each rows as person (person.id)}
    {@const said = named(person)}
    {@const now = state(person)}
    <li>
      <button
        type="button"
        class:live={person.trailing || (person.online && !person.me)}
        disabled={!person.placed}
        on:click={() => dispatch("look", person.id)}
      >
        <span class="art" class:away={person.away}>
          <svelte:component
            this={vehicles[person.type]}
            size="30px"
            bodyColor={person.colour}
            outlineColor="#ffffff"
            wheelColor="#15261C"
            loadColor="#F7DB5C"
          />
        </span>
        <span class="who">
          <span class="line">
            <strong>{said.head}</strong>
            {#if said.over}
              <span class="acct" title={said.over}>{said.over}</span>
            {/if}
            {#if person.guest}
              <em class="guest">Guest</em>
            {/if}
          </span>
          <span class="line">
            <span class="rig">{person.machineLabel}</span>
          </span>
        </span>
        <span class="crew-stat" class:mine={person.me}>
          <span
            class="state {now.tone}"
            title={now.label === "Never"
              ? now.word
              : `${now.word} ${now.label}`}
          >
            <i></i>
            <span class="sr-only">{now.word}</span>
            <span aria-hidden={now.label === "Never"}>{now.label}</span>
          </span>
          <!-- (Your own job is on the chip at the top of the map.) -->
          {#if person.operation && !person.me}
            <span class="job" title={person.operation}>{person.operation}</span>
          {/if}
        </span>
      </button>
      {#if person.me}
        {#if canDrive}
          <button
            type="button"
            class="msg"
            aria-label="Change who's driving{selfDriver
              ? ` (now ${selfDriver})`
              : ''}"
            title="Change who's driving"
            on:click={() => dispatch("driver")}
          >
            <UserRound size={19} />
          </button>
        {/if}
        <button
          type="button"
          class="msg home"
          aria-label="Home: back to the farm"
          title="Home: back to the farm"
          on:click={() => dispatch("home")}
        >
          <Home size={19} />
        </button>
      {:else}
        <button
          type="button"
          class="msg"
          aria-label="Message {person.name}{unreadBy[person.id]
            ? `, ${unreadBy[person.id]} unread`
            : ''}"
          on:click={() => dispatch("message", person.id)}
        >
          <MessageCircle size={19} />
          {#if unreadBy[person.id]}
            <span class="mn-badge">{unreadBy[person.id]}</span>
          {/if}
        </button>
      {/if}
    </li>
  {/each}
  {#if canInvite}
    <li class="last">
      <button type="button" class="invite" on:click={() => dispatch("invite")}>
        <span class="art"><UserPlus size={19} /></span>
        <span class="who">
          <strong>Invite someone</strong>
        </span>
      </button>
    </li>
  {/if}
</ul>

{#if hideStale && stale.length}
  <p class="mn-note">
    {stale.length} not seen in 10 days {stale.length === 1 ? "is" : "are"} hidden.
  </p>
{/if}
