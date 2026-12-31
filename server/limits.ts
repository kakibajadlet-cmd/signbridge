const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/** Sliding-window caps on one kind of paid request, so nobody can drain the account's credits. */
export class UsageLimiter {
  #perVisitor = new Map<string, number[]>()
  #all: number[] = []
  #hourly: number
  #daily: number

  constructor(hourly: number, daily: number) {
    this.#hourly = hourly
    this.#daily = daily
  }

  /** Records one request, or says which cap refused it. */
  take(visitor: string, now = Date.now()): 'ok' | 'visitor_limit' | 'server_limit' {
    this.#all = this.#all.filter((time) => now - time < DAY)
    for (const [key, times] of this.#perVisitor) {
      const recent = times.filter((time) => now - time < HOUR)
      if (recent.length) this.#perVisitor.set(key, recent)
      else this.#perVisitor.delete(key)
    }

    const mine = this.#perVisitor.get(visitor) ?? []
    if (mine.length >= this.#hourly) return 'visitor_limit'
    if (this.#all.length >= this.#daily) return 'server_limit'

    this.#perVisitor.set(visitor, [...mine, now])
    this.#all.push(now)
    return 'ok'
  }
}
