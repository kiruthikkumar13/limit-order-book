export type OrderSide = 'Buy' | 'Sell';
export type OrderType = 'Limit' | 'Market' | 'IOC' | 'FOK';
export type StpMode = 'None' | 'CancelResting' | 'CancelAggressing' | 'CancelBoth';

export interface SimOrder {
  id: number;
  traderId: number;
  side: OrderSide;
  price: number;
  quantity: number;
  timestamp: number;
  poolIndex: number;
}

export interface SimTrade {
  restingOrderId: number;
  aggressingOrderId: number;
  price: number;
  quantity: number;
  aggressorSide: OrderSide;
  sequence: number;
}

export interface SimLevelSummary {
  price: number;
  totalVolume: number;
  orderCount: number;
  orders: SimOrder[];
}

export interface SimSnapshot {
  bids: SimLevelSummary[];
  asks: SimLevelSummary[];
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  midPrice: number | null;
  microprice: number | null;
  imbalanceL1: number | null;
  imbalanceL3: number | null;
  activeOrders: number;
  poolHighWaterMark: number;
  poolCapacity: number;
  freeListSize: number;
  sequence: number;
  lastMessage: string;
  trades: SimTrade[];
  bitmapWords: {
    bidL2Word: bigint;
    askL2Word: bigint;
    baseTick: number;
    bestBidBit: number | null;
    bestAskBit: number | null;
  };
}

const POOL_CAPACITY = 128;
const BITMAP_BASE_TICK = 9984; // Aligns cleanly to 64-tick L2 word [9984..10047]

export class SimLimitOrderBook {
  private bids = new Map<number, SimOrder[]>();
  private asks = new Map<number, SimOrder[]>();
  private orderIndex = new Map<number, { side: OrderSide; price: number }>();
  private freeList: number[] = [];
  private bumpCursor = 0;
  private nextOrderId = 1;
  private sequence = 0;
  private trades: SimTrade[] = [];
  private lastMessage = 'Ready';
  public stpMode: StpMode = 'None';

  constructor() {
    this.seed();
  }

  private allocSlot(): number | null {
    if (this.freeList.length > 0) {
      return this.freeList.pop()!;
    }
    if (this.bumpCursor < POOL_CAPACITY) {
      return this.bumpCursor++;
    }
    return null;
  }

  private freeSlot(idx: number) {
    this.freeList.push(idx);
  }

  public reset() {
    this.bids.clear();
    this.asks.clear();
    this.orderIndex.clear();
    this.freeList = [];
    this.bumpCursor = 0;
    this.nextOrderId = 1;
    this.sequence = 0;
    this.trades = [];
    this.lastMessage = 'Book cleared';
  }

  public seed() {
    this.reset();
    const initial: Array<[OrderSide, number, number, number]> = [
      ['Buy', 10014, 120, 1],
      ['Buy', 10014, 80, 2],
      ['Buy', 10014, 150, 3],
      ['Buy', 10012, 240, 1],
      ['Buy', 10010, 190, 4],
      ['Buy', 10008, 320, 2],
      ['Buy', 10005, 410, 5],
      ['Sell', 10016, 90, 2],
      ['Sell', 10016, 110, 3],
      ['Sell', 10018, 210, 1],
      ['Sell', 10020, 260, 4],
      ['Sell', 10023, 300, 5],
      ['Sell', 10026, 380, 2],
    ];
    for (const [side, price, qty, traderId] of initial) {
      this.addOrder(side, 'Limit', price, qty, traderId);
    }
    this.lastMessage = 'Seeded 13 resting orders across 10 integer tick levels';
  }

  private sortedBidPrices(): number[] {
    return Array.from(this.bids.keys()).sort((a, b) => b - a);
  }

  private sortedAskPrices(): number[] {
    return Array.from(this.asks.keys()).sort((a, b) => a - b);
  }

  private canFillAll(side: OrderSide, type: OrderType, limitPrice: number, qty: number, traderId: number): boolean {
    let available = 0;
    const isMarket = type === 'Market';
    const oppPrices = side === 'Buy' ? this.sortedAskPrices() : this.sortedBidPrices();
    const oppMap = side === 'Buy' ? this.asks : this.bids;

    for (const px of oppPrices) {
      if (!isMarket && (side === 'Buy' ? px > limitPrice : px < limitPrice)) break;
      for (const ord of oppMap.get(px) ?? []) {
        if (this.stpMode !== 'None' && ord.traderId === traderId) {
          if (this.stpMode === 'CancelAggressing' || this.stpMode === 'CancelBoth') return false;
          continue;
        }
        available += ord.quantity;
        if (available >= qty) return true;
      }
    }
    return false;
  }

  public addOrder(
    side: OrderSide,
    type: OrderType,
    price: number,
    quantity: number,
    traderId: number,
    explicitId?: number,
  ): string {
    const qty = Math.floor(quantity);
    const px = Math.floor(price);
    if (qty <= 0) {
      this.lastMessage = 'Rejected: quantity must be > 0';
      return this.lastMessage;
    }
    if (type !== 'Market' && (px < BITMAP_BASE_TICK || px > BITMAP_BASE_TICK + 63)) {
      this.lastMessage = `RejectedOutOfRange: tick must be in [${BITMAP_BASE_TICK}, ${BITMAP_BASE_TICK + 63}]`;
      return this.lastMessage;
    }

    const orderId = explicitId ?? this.nextOrderId++;
    if (type === 'FOK' && !this.canFillAll(side, type, px, qty, traderId)) {
      this.lastMessage = `Order #${orderId} RejectedFOK (insufficient fillable liquidity at ${px})`;
      return this.lastMessage;
    }

    const entrySeq = ++this.sequence;
    let remaining = qty;
    let filled = 0;
    let tradesNow = 0;
    let stpCancelled = false;

    const oppMap = side === 'Buy' ? this.asks : this.bids;
    while (remaining > 0) {
      const oppPrices = side === 'Buy' ? this.sortedAskPrices() : this.sortedBidPrices();
      if (oppPrices.length === 0) break;
      const bestOpp = oppPrices[0];
      if (type !== 'Market' && (side === 'Buy' ? bestOpp > px : bestOpp < px)) break;

      const queue = oppMap.get(bestOpp)!;
      let i = 0;
      while (remaining > 0 && i < queue.length) {
        const resting = queue[i];
        if (this.stpMode !== 'None' && resting.traderId === traderId) {
          if (this.stpMode === 'CancelResting') {
            this.orderIndex.delete(resting.id);
            this.freeSlot(resting.poolIndex);
            queue.splice(i, 1);
            continue;
          }
          if (this.stpMode === 'CancelAggressing') {
            stpCancelled = true;
            break;
          }
          if (this.stpMode === 'CancelBoth') {
            this.orderIndex.delete(resting.id);
            this.freeSlot(resting.poolIndex);
            queue.splice(i, 1);
            stpCancelled = true;
            break;
          }
        }

        const fillQty = Math.min(remaining, resting.quantity);
        remaining -= fillQty;
        filled += fillQty;
        tradesNow++;
        resting.quantity -= fillQty;

        this.trades.unshift({
          restingOrderId: resting.id,
          aggressingOrderId: orderId,
          price: resting.price,
          quantity: fillQty,
          aggressorSide: side,
          sequence: entrySeq,
        });
        if (this.trades.length > 40) this.trades.pop();

        if (resting.quantity === 0) {
          this.orderIndex.delete(resting.id);
          this.freeSlot(resting.poolIndex);
          queue.splice(i, 1);
        } else {
          i++;
        }
      }
      if (queue.length === 0) {
        oppMap.delete(bestOpp);
      }
      if (stpCancelled) break;
    }

    if (stpCancelled) {
      this.lastMessage = `Order #${orderId} stopped by STP (${this.stpMode}), filled ${filled}`;
      return this.lastMessage;
    }

    if (remaining === 0) {
      this.lastMessage = `Order #${orderId} Filled (${filled} across ${tradesNow} trade${tradesNow === 1 ? '' : 's'})`;
      return this.lastMessage;
    }

    if (type === 'Market' || type === 'IOC' || type === 'FOK') {
      this.lastMessage =
        filled > 0
          ? `Order #${orderId} PartiallyFilled (${filled} filled, ${remaining} cancelled)`
          : `Order #${orderId} Cancelled (no crossing liquidity)`;
      return this.lastMessage;
    }

    const slot = this.allocSlot();
    if (slot === null) {
      this.lastMessage = `Order #${orderId} RejectedPoolFull`;
      return this.lastMessage;
    }

    const sideMap = side === 'Buy' ? this.bids : this.asks;
    const queue = sideMap.get(px) ?? [];
    queue.push({ id: orderId, traderId, side, price: px, quantity: remaining, timestamp: entrySeq, poolIndex: slot });
    sideMap.set(px, queue);
    this.orderIndex.set(orderId, { side, price: px });

    this.lastMessage =
      filled > 0
        ? `Order #${orderId} PartiallyFilled (${filled} filled, ${remaining} rested at ${px})`
        : `Order #${orderId} Accepted (${remaining} @ ${px}, pool slot ${slot})`;
    return this.lastMessage;
  }

  public cancelOrder(orderId: number) {
    const loc = this.orderIndex.get(orderId);
    if (!loc) return;
    const map = loc.side === 'Buy' ? this.bids : this.asks;
    const queue = map.get(loc.price);
    if (!queue) return;
    const idx = queue.findIndex((o) => o.id === orderId);
    if (idx >= 0) {
      const [removed] = queue.splice(idx, 1);
      this.freeSlot(removed.poolIndex);
      if (queue.length === 0) map.delete(loc.price);
    }
    this.orderIndex.delete(orderId);
    this.sequence++;
    this.lastMessage = `Cancelled order #${orderId} (slot returned to intrusive free-list)`;
  }

  public modifyOrder(orderId: number, newPrice: number, newQty: number) {
    const loc = this.orderIndex.get(orderId);
    if (!loc) return;
    const map = loc.side === 'Buy' ? this.bids : this.asks;
    const queue = map.get(loc.price);
    if (!queue) return;
    const ord = queue.find((o) => o.id === orderId);
    if (!ord) return;
    const q = Math.floor(newQty);
    if (q <= 0) {
      this.cancelOrder(orderId);
      return;
    }

    if (newPrice === ord.price && q <= ord.quantity) {
      ord.quantity = q;
      this.sequence++;
      this.lastMessage = `Modified #${orderId} in-place to qty ${q} (FIFO priority preserved)`;
      return;
    }

    const { side, traderId } = ord;
    this.cancelOrder(orderId);
    this.addOrder(side, 'Limit', newPrice, q, traderId, orderId);
    this.lastMessage = `Modified #${orderId} to ${q} @ ${newPrice} (moved to queue tail, priority reset)`;
  }

  public snapshot(): SimSnapshot {
    const bidPrices = this.sortedBidPrices();
    const askPrices = this.sortedAskPrices();

    const makeLevels = (prices: number[], map: Map<number, SimOrder[]>): SimLevelSummary[] =>
      prices.map((price) => {
        const orders = (map.get(price) ?? []).map((o) => ({ ...o }));
        return {
          price,
          totalVolume: orders.reduce((s, o) => s + o.quantity, 0),
          orderCount: orders.length,
          orders,
        };
      });

    const bids = makeLevels(bidPrices, this.bids);
    const asks = makeLevels(askPrices, this.asks);
    const bestBid = bids.length > 0 ? bids[0].price : null;
    const bestAsk = asks.length > 0 ? asks[0].price : null;
    const spread = bestBid !== null && bestAsk !== null ? bestAsk - bestBid : null;
    const midPrice = bestBid !== null && bestAsk !== null ? 0.5 * (bestBid + bestAsk) : null;

    let microprice: number | null = null;
    if (bestBid !== null && bestAsk !== null) {
      const bv = bids[0].totalVolume;
      const av = asks[0].totalVolume;
      if (bv + av > 0) {
        microprice = (bestBid * av + bestAsk * bv) / (bv + av);
      }
    }

    const obi = (depth: number): number | null => {
      const vb = bids.slice(0, depth).reduce((s, l) => s + l.totalVolume, 0);
      const va = asks.slice(0, depth).reduce((s, l) => s + l.totalVolume, 0);
      return vb + va > 0 ? (vb - va) / (vb + va) : null;
    };

    let bidL2Word = 0n;
    for (const p of bidPrices) {
      const bit = p - BITMAP_BASE_TICK;
      if (bit >= 0 && bit < 64) bidL2Word |= 1n << BigInt(bit);
    }
    let askL2Word = 0n;
    for (const p of askPrices) {
      const bit = p - BITMAP_BASE_TICK;
      if (bit >= 0 && bit < 64) askL2Word |= 1n << BigInt(bit);
    }

    return {
      bids,
      asks,
      bestBid,
      bestAsk,
      spread,
      midPrice,
      microprice,
      imbalanceL1: obi(1),
      imbalanceL3: obi(3),
      activeOrders: this.orderIndex.size,
      poolHighWaterMark: this.bumpCursor,
      poolCapacity: POOL_CAPACITY,
      freeListSize: this.freeList.length,
      sequence: this.sequence,
      lastMessage: this.lastMessage,
      trades: this.trades.slice(),
      bitmapWords: {
        bidL2Word,
        askL2Word,
        baseTick: BITMAP_BASE_TICK,
        bestBidBit: bestBid !== null ? bestBid - BITMAP_BASE_TICK : null,
        bestAskBit: bestAsk !== null ? bestAsk - BITMAP_BASE_TICK : null,
      },
    };
  }
}
