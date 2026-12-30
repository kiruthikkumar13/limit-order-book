import { useMemo, useRef, useState } from 'react';
import {
  OrderSide,
  OrderType,
  SimLimitOrderBook,
  SimSnapshot,
  StpMode,
} from '../lib/simEngine';

function formatHex64(val: bigint): string {
  return '0x' + val.toString(16).padStart(16, '0');
}

export function SimulatorSection() {
  const bookRef = useRef<SimLimitOrderBook | null>(null);
  if (!bookRef.current) {
    bookRef.current = new SimLimitOrderBook();
  }

  const [snap, setSnap] = useState<SimSnapshot>(() => bookRef.current!.snapshot());
  const [side, setSide] = useState<OrderSide>('Buy');
  const [orderType, setOrderType] = useState<OrderType>('Limit');
  const [price, setPrice] = useState<string>('10014');
  const [quantity, setQuantity] = useState<string>('75');
  const [traderId, setTraderId] = useState<string>('7');
  const [stpMode, setStpMode] = useState<StpMode>('None');
  const [selectedLevel, setSelectedLevel] = useState<{ side: OrderSide; price: number } | null>({
    side: 'Buy',
    price: 10014,
  });

  const sync = () => {
    setSnap(bookRef.current!.snapshot());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    bookRef.current!.addOrder(
      side,
      orderType,
      Number(price),
      Number(quantity),
      Number(traderId),
    );
    sync();
    if (orderType === 'Limit') {
      setSelectedLevel({ side, price: Math.floor(Number(price)) });
    }
  };

  const handleStpChange = (mode: StpMode) => {
    setStpMode(mode);
    bookRef.current!.stpMode = mode;
    sync();
  };

  const handleSeed = () => {
    bookRef.current!.seed();
    setSelectedLevel({ side: 'Buy', price: 10014 });
    sync();
  };

  const handleReset = () => {
    bookRef.current!.reset();
    setSelectedLevel(null);
    sync();
  };

  const handleSweep = () => {
    bookRef.current!.addOrder('Buy', 'Market', 0, 260, 99);
    sync();
  };

  const maxLevelVol = useMemo(() => {
    const all = [...snap.bids, ...snap.asks];
    return all.reduce((m, l) => Math.max(m, l.totalVolume), 1);
  }, [snap.bids, snap.asks]);

  const activeQueue = useMemo(() => {
    if (!selectedLevel) return null;
    const list = selectedLevel.side === 'Buy' ? snap.bids : snap.asks;
    return list.find((l) => l.price === selectedLevel.price) ?? null;
  }, [selectedLevel, snap.bids, snap.asks]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Interactive Order Book Simulator
          </h1>
          <p className="text-sm text-slate-600">
            Exercises the exact integer-tick FIFO matching rules, STP policies, bitmap discovery, and priority-preserving modifications.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleSweep}
            className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Sweep Ask (260)
          </button>
          <button
            type="button"
            onClick={handleSeed}
            className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Seed Book
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Microstructure metrics strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 bg-white border border-slate-200 rounded-md divide-y md:divide-y-0 divide-x divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Spread (ticks)</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.spread !== null ? snap.spread : '—'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Mid price</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.midPrice !== null ? snap.midPrice.toFixed(2) : '—'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Microprice</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#0F4C81]">
            {snap.microprice !== null ? snap.microprice.toFixed(3) : '—'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Imbalance (L1 / L3)</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.imbalanceL1 !== null ? snap.imbalanceL1.toFixed(2) : '—'}
            <span className="text-slate-400 font-normal mx-1">/</span>
            {snap.imbalanceL3 !== null ? snap.imbalanceL3.toFixed(2) : '—'}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Active / Pool HWM</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.activeOrders}
            <span className="text-slate-400 font-normal mx-1">/</span>
            {snap.poolHighWaterMark}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Free-list slots</div>
          <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.freeListSize}
          </div>
        </div>
      </div>

      {/* Main workspace grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Order Entry */}
        <form onSubmit={handleSubmit} className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Submit Order</h2>

          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            {(['Buy', 'Sell'] as OrderSide[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSide(s)}
                className={`py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  side === s
                    ? s === 'Buy'
                      ? 'bg-[#16A34A] text-white'
                      : 'bg-[#DC2626] text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600">Order Type</label>
            <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-md">
              {(['Limit', 'Market', 'IOC', 'FOK'] as OrderType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setOrderType(t)}
                  className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    orderType === t
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="sim-price" className="block text-xs font-medium text-slate-600">
                Price tick
              </label>
              <input
                id="sim-price"
                type="number"
                value={price}
                disabled={orderType === 'Market'}
                onChange={(e) => setPrice(e.target.value)}
                min={9984}
                max={10047}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/30 focus:border-[#0F4C81]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="sim-qty" className="block text-xs font-medium text-slate-600">
                Quantity
              </label>
              <input
                id="sim-qty"
                type="number"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                min={1}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/30 focus:border-[#0F4C81]"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="sim-trader" className="block text-xs font-medium text-slate-600">
              Trader ID (for STP)
            </label>
            <input
              id="sim-trader"
              type="number"
              value={traderId}
              onChange={(e) => setTraderId(e.target.value)}
              min={1}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/30 focus:border-[#0F4C81]"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-600">Self-Trade Prevention</span>
            <select
              value={stpMode}
              onChange={(e) => handleStpChange(e.target.value as StpMode)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/30 focus:border-[#0F4C81]"
            >
              <option value="None">None</option>
              <option value="CancelResting">Cancel Resting</option>
              <option value="CancelAggressing">Cancel Aggressing</option>
              <option value="CancelBoth">Cancel Both</option>
            </select>
          </div>

          <button
            type="submit"
            className={`w-full py-2.5 text-sm font-medium text-white rounded-md transition-colors ${
              side === 'Buy' ? 'bg-[#16A34A] hover:bg-[#15803D]' : 'bg-[#DC2626] hover:bg-[#B91C1C]'
            }`}
          >
            Submit {side} {orderType}
          </button>

          <p className="text-xs font-mono text-slate-600 pt-2 border-t border-slate-200 break-words">
            {snap.lastMessage}
          </p>
        </form>

        {/* Depth Ladder */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Depth of Book</h2>
            <span className="text-xs text-slate-500">Click level for FIFO queue</span>
          </div>

          <div className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
            <div className="grid grid-cols-3 px-4 py-2 text-[11px] font-sans font-medium text-slate-500 bg-slate-50">
              <span>Price</span>
              <span className="text-right">Volume</span>
              <span className="text-right">Orders</span>
            </div>

            {/* Asks (reversed so best ask sits adjacent to spread) */}
            {snap.asks.length === 0 ? (
              <div className="px-4 py-3 text-slate-400 font-sans">No resting asks</div>
            ) : (
              [...snap.asks].reverse().map((lvl) => {
                const isSelected = selectedLevel?.side === 'Sell' && selectedLevel.price === lvl.price;
                const widthPct = Math.max(4, Math.round((lvl.totalVolume / maxLevelVol) * 100));
                return (
                  <button
                    key={`ask-${lvl.price}`}
                    type="button"
                    onClick={() => setSelectedLevel({ side: 'Sell', price: lvl.price })}
                    className={`relative w-full grid grid-cols-3 px-4 py-2 text-left hover:bg-red-50/60 transition-colors ${
                      isSelected ? 'bg-red-50 ring-1 ring-inset ring-red-200' : ''
                    }`}
                  >
                    <span
                      className="absolute inset-y-0 right-0 bg-red-500/10 pointer-events-none"
                      style={{ width: `${widthPct}%` }}
                    />
                    <span className="relative text-[#DC2626] font-medium">{lvl.price}</span>
                    <span className="relative text-right text-slate-900">{lvl.totalVolume}</span>
                    <span className="relative text-right text-slate-500">{lvl.orderCount}</span>
                  </button>
                );
              })
            )}

            {/* Spread row */}
            <div className="px-4 py-2 bg-slate-50 text-xs font-sans text-slate-600 flex items-center justify-between">
              <span>Spread</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {snap.spread !== null ? `${snap.spread} ticks` : '—'}
              </span>
            </div>

            {/* Bids */}
            {snap.bids.length === 0 ? (
              <div className="px-4 py-3 text-slate-400 font-sans">No resting bids</div>
            ) : (
              snap.bids.map((lvl) => {
                const isSelected = selectedLevel?.side === 'Buy' && selectedLevel.price === lvl.price;
                const widthPct = Math.max(4, Math.round((lvl.totalVolume / maxLevelVol) * 100));
                return (
                  <button
                    key={`bid-${lvl.price}`}
                    type="button"
                    onClick={() => setSelectedLevel({ side: 'Buy', price: lvl.price })}
                    className={`relative w-full grid grid-cols-3 px-4 py-2 text-left hover:bg-emerald-50/60 transition-colors ${
                      isSelected ? 'bg-emerald-50 ring-1 ring-inset ring-emerald-200' : ''
                    }`}
                  >
                    <span
                      className="absolute inset-y-0 right-0 bg-emerald-500/10 pointer-events-none"
                      style={{ width: `${widthPct}%` }}
                    />
                    <span className="relative text-[#16A34A] font-medium">{lvl.price}</span>
                    <span className="relative text-right text-slate-900">{lvl.totalVolume}</span>
                    <span className="relative text-right text-slate-500">{lvl.orderCount}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* FIFO Queue Inspector + Bitmap */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {activeQueue
                  ? `FIFO Queue · ${selectedLevel?.side} ${activeQueue.price}`
                  : 'FIFO Queue Inspector'}
              </h2>
              {activeQueue && (
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  vol {activeQueue.totalVolume}
                </span>
              )}
            </div>

            {!activeQueue ? (
              <div className="p-4 text-sm text-slate-500">
                Select any price level in the ladder to inspect its intrusive doubly linked list and test size-down vs. size-up priority behavior.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeQueue.orders.map((ord, idx) => {
                  const volAhead = activeQueue.orders
                    .slice(0, idx)
                    .reduce((s, o) => s + o.quantity, 0);
                  return (
                    <div key={ord.id} className="p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="font-semibold text-slate-900">
                          #{ord.id} · qty {ord.quantity}
                        </span>
                        <span className="text-slate-500">
                          ahead {volAhead} · T{ord.traderId} · slot {ord.poolIndex}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            bookRef.current!.modifyOrder(ord.id, ord.price, Math.max(1, Math.floor(ord.quantity * 0.75)));
                            sync();
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
                        >
                          Size -25%
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            bookRef.current!.modifyOrder(ord.id, ord.price, Math.ceil(ord.quantity * 1.5));
                            sync();
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap shrink-0"
                        >
                          Size +50%
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            bookRef.current!.cancelOrder(ord.id);
                            sync();
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-[#DC2626] bg-red-50 hover:bg-red-100 rounded transition-colors whitespace-nowrap shrink-0 ml-auto"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Hierarchical Bitmap readout */}
          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">L2 64-bit Bitmap Word</h2>
            <p className="text-xs text-slate-500">
              Ticks {snap.bitmapWords.baseTick}–{snap.bitmapWords.baseTick + 63} mapped to one <code className="font-mono">uint64_t</code> word per side.
            </p>
            <div className="space-y-2 text-xs font-mono tabular-nums">
              <div className="flex items-center justify-between">
                <span className="text-[#16A34A]">Bid word</span>
                <span className="text-slate-900">{formatHex64(snap.bitmapWords.bidL2Word)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-500">
                <span>63 - countl_zero</span>
                <span>{snap.bitmapWords.bestBidBit !== null ? `bit ${snap.bitmapWords.bestBidBit} (${snap.bestBid})` : 'empty'}</span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                <span className="text-[#DC2626]">Ask word</span>
                <span className="text-slate-900">{formatHex64(snap.bitmapWords.askL2Word)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-500">
                <span>countr_zero</span>
                <span>{snap.bitmapWords.bestAskBit !== null ? `bit ${snap.bitmapWords.bestAskBit} (${snap.bestAsk})` : 'empty'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Trade Log */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Executed Trades</h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            seq {snap.sequence} · {snap.trades.length} shown
          </span>
        </div>
        {snap.trades.length === 0 ? (
          <div className="p-4 text-sm text-slate-500">
            No executions yet. Submit a crossing Limit, IOC, FOK, or Market order to generate fills.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left font-mono tabular-nums border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-sans font-medium text-slate-500">
                  <th className="py-2.5 px-4">Seq</th>
                  <th className="py-2.5 px-4">Aggressor Side</th>
                  <th className="py-2.5 px-4 text-right">Price</th>
                  <th className="py-2.5 px-4 text-right">Quantity</th>
                  <th className="py-2.5 px-4 text-right">Resting ID</th>
                  <th className="py-2.5 px-4 text-right">Aggressing ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {snap.trades.map((t, i) => (
                  <tr key={`${t.sequence}-${t.restingOrderId}-${i}`}>
                    <td className="py-2 px-4 text-slate-500">{t.sequence}</td>
                    <td className={`py-2 px-4 font-sans font-medium ${t.aggressorSide === 'Buy' ? 'text-[#16A34A]' : 'text-[#DC2626]'}`}>
                      {t.aggressorSide}
                    </td>
                    <td className="py-2 px-4 text-right text-slate-900">{t.price}</td>
                    <td className="py-2 px-4 text-right text-slate-900">{t.quantity}</td>
                    <td className="py-2 px-4 text-right text-slate-600">#{t.restingOrderId}</td>
                    <td className="py-2 px-4 text-right text-slate-600">#{t.aggressingOrderId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
