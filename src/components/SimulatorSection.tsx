import { useMemo, useRef, useState } from 'react';
import { OrderSide, OrderType, SimLimitOrderBook, SimSnapshot, StpMode } from '../lib/simEngine';

function formatHex64(val: bigint): string {
  return '0x' + val.toString(16).padStart(16, '0');
}

export function SimulatorSection() {
  const bookRef = useRef<SimLimitOrderBook | null>(null);
  if (!bookRef.current) bookRef.current = new SimLimitOrderBook();

  const [snap, setSnap] = useState<SimSnapshot>(() => bookRef.current!.snapshot());
  const [side, setSide] = useState<OrderSide>('Buy');
  const [orderType, setOrderType] = useState<OrderType>('Limit');
  const [price, setPrice] = useState('10014');
  const [quantity, setQuantity] = useState('75');
  const [traderId, setTraderId] = useState('7');
  const [stpMode, setStpMode] = useState<StpMode>('None');
  const [selectedLevel, setSelectedLevel] = useState<{ side: OrderSide; price: number } | null>({
    side: 'Buy',
    price: 10014,
  });

  const sync = () => setSnap(bookRef.current!.snapshot());

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    bookRef.current!.addOrder(side, orderType, Number(price), Number(quantity), Number(traderId));
    sync();
    if (orderType === 'Limit') setSelectedLevel({ side, price: Math.floor(Number(price)) });
  };

  const maxLevelVol = useMemo(() => {
    return [...snap.bids, ...snap.asks].reduce((m, l) => Math.max(m, l.totalVolume), 1);
  }, [snap.bids, snap.asks]);

  const activeQueue = useMemo(() => {
    if (!selectedLevel) return null;
    const list = selectedLevel.side === 'Buy' ? snap.bids : snap.asks;
    return list.find((l) => l.price === selectedLevel.price) ?? null;
  }, [selectedLevel, snap.bids, snap.asks]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">Simulator</h1>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              bookRef.current!.addOrder('Buy', 'Market', 0, 260, 99);
              sync();
            }}
            className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Sweep 260
          </button>
          <button
            type="button"
            onClick={() => {
              bookRef.current!.seed();
              setSelectedLevel({ side: 'Buy', price: 10014 });
              sync();
            }}
            className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Seed
          </button>
          <button
            type="button"
            onClick={() => {
              bookRef.current!.reset();
              setSelectedLevel(null);
              sync();
            }}
            className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Clear
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 bg-white border border-slate-200 rounded-md divide-y md:divide-y-0 divide-x divide-slate-200">
        <div className="p-3.5">
          <div className="text-xs text-slate-500">Spread</div>
          <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.spread ?? '—'}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-slate-500">Mid</div>
          <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.midPrice !== null ? snap.midPrice.toFixed(2) : '—'}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-slate-500">Microprice</div>
          <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-[#0F4C81]">
            {snap.microprice !== null ? snap.microprice.toFixed(3) : '—'}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-slate-500">OBI L1 / L3</div>
          <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.imbalanceL1 !== null ? snap.imbalanceL1.toFixed(2) : '—'}
            <span className="text-slate-400 font-normal mx-1">/</span>
            {snap.imbalanceL3 !== null ? snap.imbalanceL3.toFixed(2) : '—'}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-slate-500">Active / HWM</div>
          <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.activeOrders}
            <span className="text-slate-400 font-normal mx-1">/</span>
            {snap.poolHighWaterMark}
          </div>
        </div>
        <div className="p-3.5">
          <div className="text-xs text-slate-500">Free-list</div>
          <div className="mt-0.5 text-lg font-semibold font-mono tabular-nums text-slate-900">
            {snap.freeListSize}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-5 space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
            {(['Buy', 'Sell'] as OrderSide[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSide(s)}
                className={`py-1.5 text-xs font-semibold rounded transition-colors ${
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

          <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-md">
            {(['Limit', 'Market', 'IOC', 'FOK'] as OrderType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOrderType(t)}
                className={`py-1.5 text-xs font-medium rounded transition-colors ${
                  orderType === t ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="sim-price" className="block text-xs font-medium text-slate-600">Tick</label>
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
              <label htmlFor="sim-qty" className="block text-xs font-medium text-slate-600">Qty</label>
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

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="sim-trader" className="block text-xs font-medium text-slate-600">Trader ID</label>
              <input
                id="sim-trader"
                type="number"
                value={traderId}
                onChange={(e) => setTraderId(e.target.value)}
                min={1}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/30 focus:border-[#0F4C81]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="sim-stp" className="block text-xs font-medium text-slate-600">STP</label>
              <select
                id="sim-stp"
                value={stpMode}
                onChange={(e) => {
                  const m = e.target.value as StpMode;
                  setStpMode(m);
                  bookRef.current!.stpMode = m;
                  sync();
                }}
                className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/30 focus:border-[#0F4C81]"
              >
                <option value="None">None</option>
                <option value="CancelResting">Cancel Resting</option>
                <option value="CancelAggressing">Cancel Aggressor</option>
                <option value="CancelBoth">Cancel Both</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            className={`w-full py-2.5 text-sm font-medium text-white rounded-md transition-colors ${
              side === 'Buy' ? 'bg-[#16A34A] hover:bg-[#15803D]' : 'bg-[#DC2626] hover:bg-[#B91C1C]'
            }`}
          >
            Submit {side} {orderType}
          </button>

          {snap.lastMessage && (
            <div className="text-xs font-mono text-slate-600 pt-2 border-t border-slate-200">
              {snap.lastMessage}
            </div>
          )}
        </form>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-md overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 text-sm font-semibold text-slate-900">
            Book Depth
          </div>
          <div className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
            <div className="grid grid-cols-3 px-4 py-2 text-[11px] font-sans font-medium text-slate-500 bg-slate-50">
              <span>Price</span>
              <span className="text-right">Vol</span>
              <span className="text-right">Orders</span>
            </div>

            {[...snap.asks].reverse().map((lvl) => {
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
                  <span className="absolute inset-y-0 right-0 bg-red-500/10 pointer-events-none" style={{ width: `${widthPct}%` }} />
                  <span className="relative text-[#DC2626] font-medium">{lvl.price}</span>
                  <span className="relative text-right text-slate-900">{lvl.totalVolume}</span>
                  <span className="relative text-right text-slate-500">{lvl.orderCount}</span>
                </button>
              );
            })}

            <div className="px-4 py-2 bg-slate-50 text-xs font-sans text-slate-600 flex items-center justify-between">
              <span>Spread</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">{snap.spread ?? '—'}</span>
            </div>

            {snap.bids.map((lvl) => {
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
                  <span className="absolute inset-y-0 right-0 bg-emerald-500/10 pointer-events-none" style={{ width: `${widthPct}%` }} />
                  <span className="relative text-[#16A34A] font-medium">{lvl.price}</span>
                  <span className="relative text-right text-slate-900">{lvl.totalVolume}</span>
                  <span className="relative text-right text-slate-500">{lvl.orderCount}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                {activeQueue ? `FIFO · ${selectedLevel?.side} ${activeQueue.price}` : 'FIFO Queue'}
              </span>
              {activeQueue && (
                <span className="text-xs font-mono tabular-nums text-slate-500">{activeQueue.totalVolume}</span>
              )}
            </div>

            {!activeQueue ? (
              <div className="p-4 text-xs text-slate-400">Select a level</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeQueue.orders.map((ord, idx) => {
                  const volAhead = activeQueue.orders.slice(0, idx).reduce((s, o) => s + o.quantity, 0);
                  return (
                    <div key={ord.id} className="p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                        <span className="font-semibold text-slate-900">#{ord.id} · {ord.quantity}</span>
                        <span className="text-slate-500">ahead {volAhead} · T{ord.traderId}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            bookRef.current!.modifyOrder(ord.id, ord.price, Math.max(1, Math.floor(ord.quantity * 0.75)));
                            sync();
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                        >
                          -25%
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            bookRef.current!.modifyOrder(ord.id, ord.price, Math.ceil(ord.quantity * 1.5));
                            sync();
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors"
                        >
                          +50%
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            bookRef.current!.cancelOrder(ord.id);
                            sync();
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-[#DC2626] bg-red-50 hover:bg-red-100 rounded transition-colors ml-auto"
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

          <div className="bg-white border border-slate-200 rounded-md p-4 space-y-2 text-xs font-mono tabular-nums">
            <div className="text-sm font-sans font-semibold text-slate-900 mb-1">L2 Bitmap</div>
            <div className="flex items-center justify-between">
              <span className="text-[#16A34A]">Bid</span>
              <span className="text-slate-900">{formatHex64(snap.bitmapWords.bidL2Word)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-500">
              <span>lzcnt</span>
              <span>{snap.bitmapWords.bestBidBit !== null ? `bit ${snap.bitmapWords.bestBidBit}` : '—'}</span>
            </div>
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[#DC2626]">Ask</span>
              <span className="text-slate-900">{formatHex64(snap.bitmapWords.askL2Word)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-500">
              <span>tzcnt</span>
              <span>{snap.bitmapWords.bestAskBit !== null ? `bit ${snap.bitmapWords.bestAskBit}` : '—'}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
          <span className="text-sm font-semibold text-slate-900">Trades</span>
          <span className="text-xs font-mono tabular-nums text-slate-500">seq {snap.sequence}</span>
        </div>
        {snap.trades.length === 0 ? (
          <div className="p-4 text-xs text-slate-400">No trades</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left font-mono tabular-nums border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-sans font-medium text-slate-500">
                  <th className="py-2 px-4">Seq</th>
                  <th className="py-2 px-4">Side</th>
                  <th className="py-2 px-4 text-right">Price</th>
                  <th className="py-2 px-4 text-right">Qty</th>
                  <th className="py-2 px-4 text-right">Resting</th>
                  <th className="py-2 px-4 text-right">Aggressor</th>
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
