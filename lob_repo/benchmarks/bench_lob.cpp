#include <lob/order_book.hpp>

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <iomanip>
#include <iostream>
#include <memory>
#include <random>
#include <vector>

#if defined(__x86_64__) || defined(_M_X64)
#include <x86intrin.h>
#define LOB_HAS_RDTSC 1
#else
#define LOB_HAS_RDTSC 0
#endif

namespace {

enum class FlowKind : uint8_t {
    Add    = 0,
    Cancel = 1,
    Modify = 2,
    Sweep  = 3
};

struct FlowOp {
    FlowKind       kind;
    lob::OrderId   order_id;
    lob::OrderId   target_id;
    lob::PriceTick price;
    lob::Quantity  quantity;
    lob::OrderSide side;
};

#if LOB_HAS_RDTSC
inline uint64_t read_tsc() noexcept {
    unsigned int aux = 0;
    return __rdtscp(&aux);
}
#endif

double percentile(const std::vector<double>& sorted, double p) {
    if (sorted.empty()) return 0.0;
    const double idx = p * static_cast<double>(sorted.size() - 1);
    const auto lo = static_cast<std::size_t>(std::floor(idx));
    const auto hi = static_cast<std::size_t>(std::ceil(idx));
    if (lo == hi) return sorted[lo];
    const double frac = idx - static_cast<double>(lo);
    return sorted[lo] * (1.0 - frac) + sorted[hi] * frac;
}

template <typename Book>
void preseed_book(Book& book, std::mt19937_64& rng, lob::OrderId& next_id, std::vector<lob::OrderId>& live_ids) {
    std::uniform_int_distribution<lob::Quantity> qty_dist(50, 400);
    // Build a realistic 100-level deep resting book around mid tick 32,768.
    constexpr lob::PriceTick kMid = 32768;
    for (int offset = 1; offset <= 100; ++offset) {
        for (int k = 0; k < 20; ++k) {
            const lob::OrderId bid_id = next_id++;
            auto rb = book.add_order({bid_id, 1, kMid - offset, qty_dist(rng), lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
            if (rb.leaves_quantity > 0) live_ids.push_back(bid_id);

            const lob::OrderId ask_id = next_id++;
            auto ra = book.add_order({ask_id, 2, kMid + offset, qty_dist(rng), lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC});
            if (ra.leaves_quantity > 0) live_ids.push_back(ask_id);
        }
    }
}

std::vector<FlowOp> generate_synthetic_flow(std::size_t n_ops,
                                            std::mt19937_64& rng,
                                            lob::OrderId& next_id,
                                            std::vector<lob::OrderId>& live_ids) {
    std::vector<FlowOp> ops;
    ops.reserve(n_ops);

    // Power-law size distribution (Pareto alpha ~ 1.8) + clustered Poisson arrivals around mid.
    std::uniform_real_distribution<double> u01(0.0, 1.0);
    std::uniform_int_distribution<int> side_dist(0, 1);
    std::exponential_distribution<double> depth_exp(0.18);
    constexpr lob::PriceTick kMid = 32768;

    auto sample_power_law_qty = [&]() -> lob::Quantity {
        const double u = std::max(1e-6, 1.0 - u01(rng));
        const double raw = 10.0 / std::pow(u, 1.0 / 1.8);
        return static_cast<lob::Quantity>(std::clamp(raw, 1.0, 2000.0));
    };

    for (std::size_t i = 0; i < n_ops; ++i) {
        const double r = u01(rng);

        // Occasional burst sweep (~1% of ops) so cancel-to-trade ratio matches realistic ~85% cancel share.
        if (r < 0.01) {
            const auto side = side_dist(rng) ? lob::OrderSide::Buy : lob::OrderSide::Sell;
            ops.push_back({FlowKind::Sweep, next_id++, 0, 0, sample_power_law_qty() * 3, side});
            continue;
        }

        if (r < 0.43 && !live_ids.empty()) {
            const std::size_t pick = rng() % live_ids.size();
            const lob::OrderId tid = live_ids[pick];
            live_ids[pick] = live_ids.back();
            live_ids.pop_back();
            ops.push_back({FlowKind::Cancel, 0, tid, 0, 0, lob::OrderSide::Buy});
        } else if (r < 0.53 && !live_ids.empty()) {
            const std::size_t pick = rng() % live_ids.size();
            const lob::OrderId tid = live_ids[pick];
            const lob::Quantity q = sample_power_law_qty();
            const lob::PriceTick px = kMid + (side_dist(rng) ? 1 : -1) * static_cast<lob::PriceTick>(1 + depth_exp(rng));
            ops.push_back({FlowKind::Modify, 0, tid, px, q, lob::OrderSide::Buy});
        } else {
            const auto side = side_dist(rng) ? lob::OrderSide::Buy : lob::OrderSide::Sell;
            const auto offset = 1 + static_cast<lob::PriceTick>(std::min(200.0, depth_exp(rng)));
            const lob::PriceTick px = (side == lob::OrderSide::Buy) ? (kMid - offset) : (kMid + offset);
            const lob::OrderId id = next_id++;
            ops.push_back({FlowKind::Add, id, 0, px, sample_power_law_qty(), side});
            live_ids.push_back(id);
        }
    }
    return ops;
}

} // namespace

int main() {
    constexpr std::size_t kWarmupOps = 50000;
    constexpr std::size_t kBenchOps  = 500000;

    using BenchConfig = lob::BookConfig<0, 65536, 131072, 262144, lob::SelfTradePrevention::None>;
    using BenchBook   = lob::LimitOrderBook<BenchConfig, lob::NullEventListener>;

    auto book = std::make_unique<BenchBook>();
    std::mt19937_64 rng(0xBADC0FFEE0DDF00DULL);
    lob::OrderId next_id = 1;
    std::vector<lob::OrderId> live_ids;
    live_ids.reserve(kWarmupOps + kBenchOps + 10000);

    preseed_book(*book, rng, next_id, live_ids);
    const auto warmup_ops = generate_synthetic_flow(kWarmupOps, rng, next_id, live_ids);
    const auto bench_ops  = generate_synthetic_flow(kBenchOps, rng, next_id, live_ids);

    // Warm up caches and branch predictors.
    uint64_t sink = 0;
    for (const auto& op : warmup_ops) {
        lob::OrderResult r{};
        switch (op.kind) {
            case FlowKind::Add:
                r = book->add_order({op.order_id, 1, op.price, op.quantity, op.side, lob::OrderType::Limit, lob::TimeInForce::GTC});
                break;
            case FlowKind::Cancel:
                r = book->cancel_order(op.target_id);
                break;
            case FlowKind::Modify:
                r = book->modify_order(op.target_id, op.price, op.quantity);
                break;
            case FlowKind::Sweep:
                r = book->add_order({op.order_id, 2, 0, op.quantity, op.side, lob::OrderType::Market, lob::TimeInForce::IOC});
                break;
        }
        sink += r.filled_quantity + r.leaves_quantity;
    }

    std::vector<double> lat_ns;
    lat_ns.reserve(kBenchOps);
#if LOB_HAS_RDTSC
    std::vector<double> lat_cycles;
    lat_cycles.reserve(kBenchOps);
#endif

    std::size_t n_add = 0, n_cancel = 0, n_mod = 0, n_sweep = 0;
    uint64_t total_trades = 0;

    const auto total_start = std::chrono::steady_clock::now();
    for (const auto& op : bench_ops) {
        const auto t0 = std::chrono::steady_clock::now();
#if LOB_HAS_RDTSC
        const uint64_t c0 = read_tsc();
#endif
        lob::OrderResult r{};
        switch (op.kind) {
            case FlowKind::Add:
                r = book->add_order({op.order_id, 1, op.price, op.quantity, op.side, lob::OrderType::Limit, lob::TimeInForce::GTC});
                ++n_add;
                break;
            case FlowKind::Cancel:
                r = book->cancel_order(op.target_id);
                ++n_cancel;
                break;
            case FlowKind::Modify:
                r = book->modify_order(op.target_id, op.price, op.quantity);
                ++n_mod;
                break;
            case FlowKind::Sweep:
                r = book->add_order({op.order_id, 2, 0, op.quantity, op.side, lob::OrderType::Market, lob::TimeInForce::IOC});
                ++n_sweep;
                break;
        }
#if LOB_HAS_RDTSC
        const uint64_t c1 = read_tsc();
#endif
        const auto t1 = std::chrono::steady_clock::now();

        lat_ns.push_back(std::chrono::duration<double, std::nano>(t1 - t0).count());
#if LOB_HAS_RDTSC
        lat_cycles.push_back(static_cast<double>(c1 - c0));
#endif
        total_trades += r.trades_executed;
        sink += r.filled_quantity + r.leaves_quantity;
    }
    const auto total_end = std::chrono::steady_clock::now();
    const double total_sec = std::chrono::duration<double>(total_end - total_start).count();

    std::sort(lat_ns.begin(), lat_ns.end());
#if LOB_HAS_RDTSC
    std::sort(lat_cycles.begin(), lat_cycles.end());
#endif

    // Also measure uninstrumented sustained batch throughput (no per-op clock overhead).
    auto book2 = std::make_unique<BenchBook>();
    std::mt19937_64 rng2(0x123456789ABCDEF0ULL);
    lob::OrderId next_id2 = 1;
    std::vector<lob::OrderId> live2;
    live2.reserve(kBenchOps + 10000);
    preseed_book(*book2, rng2, next_id2, live2);
    const auto raw_ops = generate_synthetic_flow(kBenchOps, rng2, next_id2, live2);

    const auto raw_t0 = std::chrono::steady_clock::now();
    for (const auto& op : raw_ops) {
        lob::OrderResult r{};
        switch (op.kind) {
            case FlowKind::Add:
                r = book2->add_order({op.order_id, 1, op.price, op.quantity, op.side, lob::OrderType::Limit, lob::TimeInForce::GTC});
                break;
            case FlowKind::Cancel:
                r = book2->cancel_order(op.target_id);
                break;
            case FlowKind::Modify:
                r = book2->modify_order(op.target_id, op.price, op.quantity);
                break;
            case FlowKind::Sweep:
                r = book2->add_order({op.order_id, 2, 0, op.quantity, op.side, lob::OrderType::Market, lob::TimeInForce::IOC});
                break;
        }
        sink += r.filled_quantity + r.leaves_quantity;
    }
    const auto raw_t1 = std::chrono::steady_clock::now();
    const double raw_sec = std::chrono::duration<double>(raw_t1 - raw_t0).count();
    volatile uint64_t final_sink = sink;

    std::cout << std::fixed << std::setprecision(1);
    std::cout << "=== Header-Only C++20 Limit Order Book Benchmark ===\n";
    std::cout << "Operations      : " << kBenchOps << " (add=" << n_add
              << ", cancel=" << n_cancel << ", modify=" << n_mod
              << ", sweep=" << n_sweep << ")\n";
    std::cout << "Trades executed : " << total_trades
              << " (cancel/trade ratio: " << (total_trades > 0 ? static_cast<double>(n_cancel) / static_cast<double>(total_trades) : 0.0) << "x)\n";
    std::cout << "Uninstrumented  : " << (static_cast<double>(kBenchOps) / raw_sec) / 1e6
              << " M ops/sec (" << (raw_sec * 1e9 / static_cast<double>(kBenchOps)) << " ns/op avg)\n";
    std::cout << "Timed loop      : " << (static_cast<double>(kBenchOps) / total_sec) / 1e6
              << " M ops/sec (includes clock overhead)\n";
    std::cout << "Latency (ns)    : p50=" << percentile(lat_ns, 0.50)
              << "  p90=" << percentile(lat_ns, 0.90)
              << "  p99=" << percentile(lat_ns, 0.99)
              << "  p99.9=" << percentile(lat_ns, 0.999)
              << "  max=" << lat_ns.back() << '\n';
#if LOB_HAS_RDTSC
    std::cout << "Latency (cycles): p50=" << percentile(lat_cycles, 0.50)
              << "  p90=" << percentile(lat_cycles, 0.90)
              << "  p99=" << percentile(lat_cycles, 0.99)
              << "  p99.9=" << percentile(lat_cycles, 0.999) << '\n';
#endif
    std::cout << "Pool HWM        : " << book->pool_high_water_mark()
              << " / " << BenchConfig::max_orders
              << "  (final active: " << book->active_order_count() << ")\n";
    std::cout << "Sink checksum   : " << final_sink << '\n';
    return 0;
}
