/**
 * Allocation-free binary min-heap storing cell indices and float priorities in TypedArrays.
 * Supports O(log N) decrease-key via posInHeap so rounded diagonal propagation works accurately.
 */
export class FrontierHeap {
  private cells: Int32Array;
  private priorities: Float32Array;
  private count = 0;
  private readonly inHeapStamp: Uint32Array;
  private readonly posInHeap: Int32Array;
  private stamp = 1;

  /** Zero-allocation pop returning cell index; read `lastPoppedPriority` right after. */
  lastPoppedPriority = 0;

  constructor(maxCells: number, initialCapacity = 512) {
    this.cells = new Int32Array(initialCapacity);
    this.priorities = new Float32Array(initialCapacity);
    this.inHeapStamp = new Uint32Array(maxCells);
    this.posInHeap = new Int32Array(maxCells);
  }

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
    this.stamp++;
    if (this.stamp === 0xffffffff) {
      this.inHeapStamp.fill(0);
      this.stamp = 1;
    }
  }

  private ensureCapacity(): void {
    if (this.count < this.cells.length) return;
    const newCap = this.cells.length * 2;
    const nextCells = new Int32Array(newCap);
    nextCells.set(this.cells);
    this.cells = nextCells;

    const nextPriorities = new Float32Array(newCap);
    nextPriorities.set(this.priorities);
    this.priorities = nextPriorities;
  }

  push(cellIdx: number, priority: number): void {
    if (this.inHeapStamp[cellIdx] === this.stamp) {
      const pos = this.posInHeap[cellIdx];
      if (priority < this.priorities[pos]) {
        this.priorities[pos] = priority;
        this.siftUp(pos);
      }
      return;
    }

    this.inHeapStamp[cellIdx] = this.stamp;
    this.ensureCapacity();
    const pos = this.count++;
    this.cells[pos] = cellIdx;
    this.priorities[pos] = priority;
    this.posInHeap[cellIdx] = pos;
    this.siftUp(pos);
  }

  pop(): number {
    const cellIdx = this.cells[0];
    this.lastPoppedPriority = this.priorities[0];
    this.inHeapStamp[cellIdx] = 0;
    this.count--;

    if (this.count > 0) {
      const moved = this.cells[this.count];
      this.cells[0] = moved;
      this.priorities[0] = this.priorities[this.count];
      this.posInHeap[moved] = 0;
      this.siftDown(0);
    }

    return cellIdx;
  }

  private siftUp(index: number): void {
    let i = index;
    const priorities = this.priorities;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (priorities[parent] <= priorities[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  private siftDown(index: number): void {
    let i = index;
    const n = this.count;
    const priorities = this.priorities;

    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;

      if (left < n && priorities[left] < priorities[smallest]) smallest = left;
      if (right < n && priorities[right] < priorities[smallest]) smallest = right;
      if (smallest === i) break;

      this.swap(i, smallest);
      i = smallest;
    }
  }

  private swap(a: number, b: number): void {
    const ca = this.cells[a];
    const cb = this.cells[b];
    this.cells[a] = cb;
    this.cells[b] = ca;
    this.posInHeap[ca] = b;
    this.posInHeap[cb] = a;

    const tp = this.priorities[a];
    this.priorities[a] = this.priorities[b];
    this.priorities[b] = tp;
  }
}
