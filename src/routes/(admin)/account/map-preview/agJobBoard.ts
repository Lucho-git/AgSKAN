/**
 * The farm's Agworld jobs, as the map keeps them: which Agworld account
 * the farm reads its plans and work orders from, and who on the crew has
 * which job. The jobs themselves are read from Agworld by the Jobs tool
 * (nothing is ever written there); taking a job and giving one away are
 * kept in AgSKAN (`agworld_job_claims`) and heard by everyone on the map.
 */
import { writable, type Writable } from "svelte/store"
import type { AgworldAccount } from "$lib/api/agworldApi"
import type { JobClaim } from "$lib/agworld/jobClaims"
import {
  acceptJobClaim,
  giveJobClaim,
  loadAgworldAccount,
  loadJobClaims,
  releaseJobClaim,
  watchJobClaims,
  type ClaimedJob,
} from "./liveData"

export class AgJobBoard {
  /** The farm's Agworld account: undefined while looking, null if none. */
  readonly account: Writable<AgworldAccount | null | undefined> =
    writable(undefined)
  /** Who has what, the latest change first. */
  readonly claims: Writable<JobClaim[]> = writable([])
  /** Someone has just given this person a job. */
  readonly given: Writable<JobClaim | null> = writable(null)
  readonly problem: Writable<string | null> = writable(null)

  private byJob = new Map<string, JobClaim>()
  private stop: (() => void) | null = null
  private demo = false
  private turn = 0

  constructor(
    private mapId: string,
    private userId: string,
    private myName: string,
  ) {}

  start(demo: boolean) {
    this.demo = demo
    loadAgworldAccount(this.mapId)
      .then((account) => this.account.set(account))
      .catch(() => this.account.set(null))
    this.read()
    this.stop = watchJobClaims(this.mapId, (claim) => {
      // (Stand-in jobs are only heard where the demo switch is on.)
      if (claim.demo !== this.demo) return
      const before = this.byJob.get(claim.jobId)
      this.keep(claim)
      if (
        claim.holderId === this.userId &&
        claim.givenBy !== this.userId &&
        !claim.acceptedAt &&
        before?.holderId !== this.userId
      )
        this.given.set(claim)
    })
  }

  /** Switch between the farm's own jobs and the stand-in season. */
  setDemo(demo: boolean) {
    if (demo === this.demo) return
    this.demo = demo
    this.read()
  }

  destroy() {
    this.stop?.()
    this.stop = null
  }

  private read() {
    const turn = ++this.turn
    this.byJob.clear()
    this.publish()
    loadJobClaims(this.mapId, this.demo)
      .then((claims) => {
        if (turn !== this.turn) return
        for (const claim of claims) this.byJob.set(claim.jobId, claim)
        this.publish()
      })
      .catch(() => {})
  }

  private keep(claim: JobClaim) {
    this.byJob.set(claim.jobId, claim)
    this.publish()
  }

  private publish() {
    this.claims.set(
      [...this.byJob.values()].sort((a, b) => b.updatedAt - a.updatedAt),
    )
  }

  private failed(what: string) {
    this.problem.set(navigator.onLine ? what : `No signal: ${what}`)
  }

  /** Take a job yourself, or give it to one of the crew. */
  async give(job: ClaimedJob, to: { id: string; name: string } | null) {
    const mine = !to || to.id === this.userId
    try {
      const claim = await giveJobClaim({
        mapId: this.mapId,
        job,
        existing: this.byJob.get(job.id) ?? null,
        holderId: mine ? this.userId : to.id,
        holderName: mine ? this.myName : to.name,
        byId: this.userId,
        byName: this.myName,
        accepted: mine,
      })
      if (!claim) {
        this.problem.set("Someone else has that one now.")
        this.read()
        return false
      }
      this.keep(claim)
      return true
    } catch {
      this.failed("that didn't save. Try again.")
      return false
    }
  }

  /** Say yes to a job you were given. */
  async accept(jobId: string) {
    const claim = this.byJob.get(jobId)
    if (!claim) return false
    try {
      const mine = await acceptJobClaim(claim.id, this.userId)
      if (mine) this.keep(mine)
      else this.read()
      return !!mine
    } catch {
      this.failed("that didn't save. Try again.")
      return false
    }
  }

  /** Hand a job back, so nobody has it. */
  async release(jobId: string) {
    const claim = this.byJob.get(jobId)
    if (!claim) return false
    try {
      const freed = await releaseJobClaim(claim.id)
      if (freed) this.keep(freed)
      else this.problem.set("That one isn't yours to hand back.")
      return !!freed
    } catch {
      this.failed("that didn't save. Try again.")
      return false
    }
  }
}
