import { COMPLEXITY_ROWS } from '../data/repoFiles';

interface OverviewSectionProps {
  onNavigate: (tab: 'simulator' | 'code' | 'verification') => void;
}

export function OverviewSection({ onNavigate }: OverviewSectionProps) {
  return (
    <div className="space-y-10">
      <section className="space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <h1
            className="font-semibold tracking-tight text-slate-900"
            style={{ fontSize: 'clamp(1.85rem, 3.4vw, 2.75rem)', lineHeight: 1.1, textWrap: 'balance' }}
          >
            C++20 Limit Order Book &amp; Matching Engine
          </h1>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('code')}
              className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] hover:bg-[#0B3B66] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Source Code
            </button>
            <button
              type="button"
              onClick={() => onNavigate('simulator')}
              className="px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              Simulator
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-md bg-white overflow-hidden">
          <div className="p-5 border-b lg:border-b-0 border-r border-slate-200">
            <div className="text-xs text-slate-500">Throughput</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">11.0 M/s</div>
          </div>
          <div className="p-5 border-b lg:border-b-0 lg:border-r border-slate-200">
            <div className="text-xs text-slate-500">Avg Latency</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">90.5 ns</div>
          </div>
          <div className="p-5 border-r border-slate-200">
            <div className="text-xs text-slate-500">Differential Fuzz</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-slate-900">500,000</div>
          </div>
          <div className="p-5">
            <div className="text-xs text-slate-500">Hot-Path Allocs</div>
            <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#16A34A]">0 B</div>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">Memory Layout</h2>
          <button
            type="button"
            onClick={() => onNavigate('verification')}
            className="text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
          >
            Benchmarks
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-md p-6 overflow-x-auto">
          <svg
            viewBox="0 0 920 296"
            className="w-full min-w-[720px] h-auto"
            role="img"
            aria-label="HierarchicalBitmap to PriceLevel to intrusive OrderNode DLL with ObjectPool and FlatOrderMap"
          >
            <rect x="20" y="16" width="560" height="80" rx="4" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
            <text x="36" y="38" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="13" fontWeight="600" fill="#0F172A">
              HierarchicalBitmap&lt;65536&gt;
            </text>
            <text x="36" y="60" fontFamily="JetBrains Mono, monospace" fontSize="11.5" fill="#334155">
              L0 (1 × u64) → L1 (16 × u64) → L2 (1,024 × u64)
            </text>
            <text x="36" y="80" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#0F4C81">
              std::countl_zero / std::countr_zero
            </text>

            <line x1="300" y1="96" x2="300" y2="122" stroke="#64748B" strokeWidth="1.25" />
            <polygon points="295,118 305,118 300,126" fill="#64748B" />
            <text x="312" y="114" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#64748B">
              tick_idx
            </text>

            <rect x="20" y="126" width="560" height="56" rx="4" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1" />
            <text x="36" y="148" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="13" fontWeight="600" fill="#0F172A">
              PriceLevel[65536] · 32 B
            </text>
            <text x="36" y="168" fontFamily="JetBrains Mono, monospace" fontSize="11.5" fill="#334155">
              head* | tail* | total_volume | order_count
            </text>

            <line x1="115" y1="182" x2="115" y2="210" stroke="#16A34A" strokeWidth="1.25" />
            <polygon points="110,206 120,206 115,214" fill="#16A34A" />

            {[20, 215, 410].map((x, idx) => (
              <g key={x}>
                <rect x={x} y={214} width="170" height="64" rx="4" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1" />
                <text x={x + 12} y={236} fontFamily="JetBrains Mono, monospace" fontSize="11.5" fontWeight="600" fill="#0F172A">
                  OrderNode #{idx + 1} · 64 B
                </text>
                <text x={x + 12} y={254} fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#475569">
                  prev* | next* | id | px
                </text>
                <text x={x + 12} y={268} fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#475569">
                  qty | ts | pool_idx
                </text>
              </g>
            ))}

            <line x1="190" y1="246" x2="215" y2="246" stroke="#475569" strokeWidth="1.2" />
            <polygon points="195,242 195,250 189,246" fill="#475569" />
            <polygon points="210,242 210,250 216,246" fill="#475569" />

            <line x1="385" y1="246" x2="410" y2="246" stroke="#475569" strokeWidth="1.2" />
            <polygon points="390,242 390,250 384,246" fill="#475569" />
            <polygon points="405,242 405,250 411,246" fill="#475569" />

            <rect x="625" y="16" width="275" height="80" rx="4" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1" />
            <text x="641" y="38" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="13" fontWeight="600" fill="#0F172A">
              FlatOrderMap&lt;2N&gt;
            </text>
            <text x="641" y="60" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#334155">
              OrderId → pool_idx
            </text>
            <text x="641" y="80" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#64748B">
              Fibonacci · backward-shift
            </text>

            <line x1="762" y1="96" x2="762" y2="122" stroke="#64748B" strokeWidth="1.25" />
            <polygon points="757,118 767,118 762,126" fill="#64748B" />

            <rect x="625" y="126" width="275" height="152" rx="4" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1" />
            <text x="641" y="150" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="13" fontWeight="600" fill="#0F172A">
              ObjectPool&lt;OrderNode, N&gt;
            </text>
            <text x="641" y="174" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#334155">
              alignas(64) Slot[N]
            </text>
            <text x="641" y="198" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#0F4C81">
              uint32_t next_free
            </text>
            <text x="641" y="220" fontFamily="JetBrains Mono, monospace" fontSize="11" fill="#334155">
              std::byte raw[64]
            </text>
            <text x="641" y="254" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fill="#16A34A">
              Free-list + bump cursor
            </text>

            <line x1="625" y1="246" x2="582" y2="246" stroke="#64748B" strokeWidth="1.2" strokeDasharray="4 3" />
            <polygon points="586,242 586,250 580,246" fill="#64748B" />
          </svg>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">Complexity</h2>
        <div className="bg-white border border-slate-200 rounded-md overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">Operation</th>
                <th className="py-2.5 px-4">Avg</th>
                <th className="py-2.5 px-4">Worst</th>
                <th className="py-2.5 px-4">Mechanism</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {COMPLEXITY_ROWS.map((row) => (
                <tr key={row.op} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">{row.op}</td>
                  <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-[#0F4C81] whitespace-nowrap">{row.avg}</td>
                  <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">{row.worst}</td>
                  <td className="py-2.5 px-4 text-slate-600">{row.mech}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
