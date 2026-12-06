/** Fixed-capacity buffer: once full, each push overwrites the oldest entry. */
export class RingBuffer<T> {
  private readonly items: T[];
  private next = 0;
  private count = 0;

  constructor(public readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('RingBuffer capacity must be a positive integer');
    }
    this.items = new Array<T>(capacity);
  }

  get size(): number {
    return this.count;
  }

  push(item: T): void {
    this.items[this.next] = item;
    this.next = (this.next + 1) % this.capacity;
    this.count = Math.min(this.count + 1, this.capacity);
  }

  /** Oldest first. */
  toArray(): T[] {
    if (this.count < this.capacity) {
      return this.items.slice(0, this.count);
    }
    return [...this.items.slice(this.next), ...this.items.slice(0, this.next)];
  }

  clear(): void {
    this.items.fill(undefined as unknown as T);
    this.next = 0;
    this.count = 0;
  }
}
