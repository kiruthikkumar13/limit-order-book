import { COMPLEXITY_ROWS, VERIFIED_RESULTS } from '../data/repoFiles';

interface OverviewSectionProps {
  onNavigate: (tab: 'simulator' | 'code' | 'verification') => void;
}

export function OverviewSection({ onNavigate }: OverviewSectionProps) {
  return (
    <div className="space-y-12">
      {/* Hero */}
      <section className="space-y-6">
        <div className="max-w-3xl space-y-4">
          <p className="text-xs font-medium text-slate-500">
            Single-threaded · Header-only C++20 · Zero heap allocations on hot path
          </p>
          <h1
            className="font-semibold tracking-tight text-slate-900"
            style={{ fontSize: 'clamp(2rem, 3.8vw, 3.25rem)', lineHeight: 1.08, textWrap: 'balance' }}
          >
            Deterministic Limit Order Book &amp; Matching Engine
          </h1>
          <p className="text-base leading-relaxed text-slate-600 max-w-2xl">
            Built with integer-tick accounting, a cache-line-aligned intrusive object pool,
            tombstone-free open-addressed lookup, and 3-level 64-bit hierarchical bitmaps for
            constant-time best bid and ask discovery. Verified against a 500,000-operation
            differential oracle with zero warnings under strict C++20 flags.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('code')}
            className="px-5 py-2.5 text-sm font-medium text-white bg-[#0F4C81] hover:bg-[#0B3B66] rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Browse Source Files
          </button>
          <button
            type="button"
            onClick={() => onNavigate('simulator')}
            className="px-5 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Open Live Simulator
          </button>
        </div>

        {/* Verified single-row strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-b border-slate-200 bg-white">
          <div className="p-5 border-b lg:border-b-0 border-r border-slate-200">
            <div className="text-xs text-slate-500">Sustained throughput</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
              11.0 M/s
            </div>
            <div className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              90.5 ns/op uninstrumented
            </div>
          </div>
          <div className="p-5 border-b lg:border-b-0 lg:border-r border-slate-200">
            <div className="text-xs text-slate-500">Differential fuzz check</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
              500,000
            </div>
            <div className="mt-1 text-xs text-slate-500">
              ops matched bit-for-bit
            </div>
          </div>
          <div className="p-5 border-r border-slate-200">
            <div className="text-xs text-slate-500">Hot-path allocations</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#16A34A]">
              0 bytes
            </div>
            <div className="mt-1 text-xs text-slate-500">
              verified via operator new trap
            </div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500">Node &amp; level footprint</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">
              64 B / 32 B
            </div>
            <div className="mt-1 text-xs text-slate-500">
              static_assert cache alignment
            </div>
          </div>
        </div>
      </section>

      {/* Memory Layout Diagram */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-slate-900">
              System Architecture &amp; Memory Layout
            </h2>
            <p className="text-sm text-slate-600">
              Pointer-minimal hot path keeping active bitmasks in L1D cache and orders inside single 64-byte cache lines.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('verification')}
            className="text-sm font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            View compiler &amp; benchmark output
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-6 overflow-x-auto">
          <svg
            viewBox="0 0 920 330"
            className="w-full min-w-[720px] h-auto"
            role="img"
            aria-label="Memory layout diagram showing HierarchicalBitmap pointing to PriceLevel array, intrusive FIFO OrderNode doubly linked list, ObjectPool contiguous storage, and FlatOrderMap index"
          >
            {/* HierarchicalBitmap Box */}
            <rect x="20" y="20" width="560" height="82" rx="4" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
            <text x="36" y="42" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="13" fontWeight="600" fill="#0F172A">
              HierarchicalBitmap&lt;65536&gt;  (~8.3 KB per side · L1D resident)
            </text>
            <text x="36" y="65" fontFamily="JetBrains Mono, monospace" fontSize="11.5" fill="#334155">
              L0 Root (1 × u64)  →  L1 Summary (16 × u64)  →  L2 Leaf (1,024 × u64)
            </text>
            <text x="36" y="86" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#0F4C81">
              std::countl_zero (best bid)  /  std::countr_zero (best ask)  ·  3 instructions on empty
            </text>

            {/* Arrow Bitmap -> PriceLevel */}
            <line x1="300" y1="102" x2="300" y2="128" stroke="#64748B" strokeWidth="1.25" />
            <polygon points="295,124 305,124 300,132" fill="#64748B" />
            <text x="312" y="121" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#64748B">
              tick_idx = price - MinTick
            </text>

            {/* PriceLevel Array */}
            <rect x="20" y="132" width="560" height="58" rx="4" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1" />
            <text x="36" y="154" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="13" fontWeight="600" fill="#0F172A">
              PriceLevel[65536]  (32 bytes / level · 2 levels per cache line)
            </text>
            <text x="36" y="175" fontFamily="JetBrains Mono, monospace" fontSize="11.5" fill="#334155">
              head* (8B)  |  tail* (8B)  |  total_volume (8B)  |  order_count (4B)  |  pad (4B)
            </text>

            {/* Arrow PriceLevel -> Intrusive DLL */}
            <line x1="115" y1="190" x2="115" y2="218" stroke="#16A34A" strokeWidth="1.25" />
            <polygon points="110,214 120,214 115,222" fill="#16A34A" />
            <text x="126" y="211" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#16A34A">
              FIFO queue head
            </text>

            {/* 3 OrderNodes */}
            {[20, 215, 410].map((x, idx) => (
              <g key={x}>
                <rect x={x} y={222} width="170" height="68" rx="4" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1" />
                <text x={x + 12} y={244} fontFamily="JetBrains Mono, monospace" fontSize="11.5" fontWeight="600" fill="#0F172A">
                  OrderNode #{idx + 1} (64 B)
                </text>
                <text x={x + 12} y={262} fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#475569">
                  prev* | next* | id | px
                </text>
                <text x={x + 12} y={278} fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#475569">
                  qty | ts | pool_idx
                </text>
              </g>
            ))}

            {/* Bidirectional arrows between nodes */}
            <line x1="190" y1="256" x2="215" y2="256" stroke="#475569" strokeWidth="1.2" />
            <polygon points="195,252 195,260 189,256" fill="#475569" />
            <polygon points="210,252 210,260 216,256" fill="#475569" />

            <line x1="385" y1="256" x2="410" y2="256" stroke="#475569" strokeWidth="1.2" />
            <polygon points="390,252 390,260 384,256" fill="#475569" />
            <polygon points="405,252 405,260 411,256" fill="#475569" />

            {/* ObjectPool Box on Right */}
            <rect x="625" y="132" width="275" height="158" rx="4" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
            <text x="641" y="156" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="13" fontWeight="600" fill="#0F172A">
              ObjectPool&lt;OrderNode, N&gt;
            </text>
            <text x="641" y="178" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#334155">
              alignas(64) contiguous array
            </text>
            <text x="641" y="198" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#334155">
              union Slot &#123;
            </text>
            <text x="653" y="216" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#0F4C81">
              uint32_t next_free;
            </text>
            <text x="653" y="234" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#334155">
              byte raw[64];
            </text>
            <text x="641" y="252" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#334155">
              &#125;;
            </text>
            <text x="641" y="274" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#16A34A">
              Lazy bump + intrusive free-list
            </text>

            {/* Arrow Pool -> Node 3 */}
            <line x1="625" y1="256" x2="582" y2="256" stroke="#64748B" strokeWidth="1.2" strokeDasharray="4 3" />
            <polygon points="586,252 586,260 580,256" fill="#64748B" />

            {/* FlatOrderMap Top Right */}
            <rect x="625" y="20" width="275" height="82" rx="4" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1" />
            <text x="641" y="42" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="13" fontWeight="600" fill="#0F172A">
              FlatOrderMap&lt;2N&gt;
            </text>
            <text x="641" y="64" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#334155">
              OrderId → uint32_t pool_idx
            </text>
            <text x="641" y="84" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#64748B">
              Fibonacci hash · backward-shift
            </text>

            {/* Arrow FlatOrderMap -> ObjectPool */}
            <line x1="762" y1="102" x2="762" y2="128" stroke="#64748B" strokeWidth="1.25" />
            <polygon points="757,124 767,124 762,132" fill="#64748B" />
            <text x="772" y="121" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#64748B">
              O(1) cancel/mod
            </text>

            {/* Footer caption inside SVG */}
            <text x="20" y="314" fontFamily="DM Sans, sans-serif" fontSize="11.5" fill="#64748B">
              Verified on {VERIFIED_RESULTS.compiler} with zero hot-path allocations.
            </text>
          </svg>
        </div>
      </section>

      {/* Complexity Matrix */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">
          Algorithmic Complexity
        </h2>
        <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Operation</th>
                <th className="py-3 px-4">Average</th>
                <th className="py-3 px-4">Worst Case</th>
                <th className="py-3 px-4">Implementation Mechanism</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {COMPLEXITY_ROWS.map((row) => (
                <tr key={row.operation} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{row.operation}</td>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums text-[#0F4C81] whitespace-nowrap">{row.avg}</td>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">{row.worst}</td>
                  <td className="py-3 px-4 text-slate-600">{row.mechanism}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Design Trade-offs */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold tracking-tight text-slate-900">
          Design Trade-offs vs. Standard Containers
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-md p-6 space-y-2">
            <h3 className="text-base font-semibold text-slate-900">Pool Allocation vs. std::list</h3>
            <p className="text-sm leading-relaxed text-slate-600">
              Standard <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">std::list</code> invokes the heap allocator per resting order, producing lock contention and fragmentation spikes at p99.9. The fixed-capacity <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">ObjectPool</code> keeps every 64-byte node contiguous in memory and reuses slots via an intrusive index stack.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-md p-6 space-y-2">
            <h3 className="text-base font-semibold text-slate-900">Hierarchical Bitmaps vs. std::map</h3>
            <p className="text-sm leading-relaxed text-slate-600">
              Replacing red-black tree node chasing (<code className="text-xs bg-slate-100 px-1 py-0.5 rounded">O(log P)</code>) with 3-level 64-bit bitmasks reduces best-level discovery to hardware <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">lzcnt</code> / <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">tzcnt</code> instructions. The trade-off is a bounded tick window (65,536 ticks by default, expandable to 262,144).
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-md p-6 space-y-2">
            <h3 className="text-base font-semibold text-slate-900">Backward-Shift Hashing vs. std::unordered_map</h3>
            <p className="text-sm leading-relaxed text-slate-600">
              Open addressing with Fibonacci hashing stores 16-byte entries inline (4 per cache line) with load capped at 0.5. Tombstone-free backward-shift deletion prevents probe chains from degrading under high cancel-to-trade churn.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-md p-6 space-y-2">
            <h3 className="text-base font-semibold text-slate-900">Static Concept Dispatch vs. Virtual Listeners</h3>
            <p className="text-sm leading-relaxed text-slate-600">
              Templating the book on an <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">EventListener</code> concept removes vtable indirection. With the default <code className="text-xs bg-slate-100 px-1 py-0.5 rounded">NullEventListener</code>, the compiler eliminates callback code completely from the matching loop.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
