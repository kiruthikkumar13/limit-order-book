#include <lob/order_book.hpp>

#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <iostream>
#include <memory>
#include <new>
#include <vector>

// -----------------------------------------------------------------------------
// Global allocation detector to prove zero heap allocations on the hot path.
// -----------------------------------------------------------------------------
#if defined(__SANITIZE_ADDRESS__)
#define LOB_ASAN_ENABLED 1
#elif defined(__has_feature)
#if __has_feature(address_sanitizer)
#define LOB_ASAN_ENABLED 1
#else
#define LOB_ASAN_ENABLED 0
#endif
#else
#define LOB_ASAN_ENABLED 0
#endif

static std::atomic<bool> g_track_allocations{false};
static std::atomic<std::size_t> g_alloc_count{0};

#if !LOB_ASAN_ENABLED
void* operator new(std::size_t size) {
    if (g_track_allocations.load(std::memory_order_relaxed)) {
        g_alloc_count.fetch_add(1, std::memory_order_relaxed);
    }
    void* ptr = std::malloc(size == 0 ? 1 : size);
    if (!ptr) {
        throw std::bad_alloc{};
    }
    return ptr;
}

void operator delete(void* ptr) noexcept {
    std::free(ptr);
}

void operator delete(void* ptr, std::size_t) noexcept {
    std::free(ptr);
}
#endif

namespace {

int g_failures = 0;

void check(bool cond, const char* expr, int line) {
    if (!cond) {
        std::cerr << "[FAIL] line " << line << ": " << expr << '\n';
        ++g_failures;
    }
}

#define CHECK(expr) check((expr), #expr, __LINE__)

bool approx_eq(double a, double b, double eps = 1e-9) {
    return std::fabs(a - b) <= eps;
}

using TestConfig = lob::BookConfig<1000, 65536, 4096, 8192, lob::SelfTradePrevention::None>;
using TestRecorder = lob::RecordingEventListener<1024, 4096>;
using TestBook = lob::LimitOrderBook<TestConfig, TestRecorder>;

using StpCancelRestingCfg = lob::BookConfig<1000, 65536, 1024, 2048, lob::SelfTradePrevention::CancelResting>;
using StpCancelAggCfg     = lob::BookConfig<1000, 65536, 1024, 2048, lob::SelfTradePrevention::CancelAggressing>;
using StpCancelBothCfg    = lob::BookConfig<1000, 65536, 1024, 2048, lob::SelfTradePrevention::CancelBoth>;

using SmallPoolCfg = lob::BookConfig<1000, 4096, 4, 16, lob::SelfTradePrevention::None>;

void test_hierarchical_bitmap() {
    lob::HierarchicalBitmap<65536> bm;
    CHECK(bm.empty());
    CHECK(bm.highest_set() == lob::kInvalidIndex);
    CHECK(bm.lowest_set() == lob::kInvalidIndex);

    bm.set(0);
    bm.set(63);
    bm.set(64);
    bm.set(4095);
    bm.set(4096);
    bm.set(65535);

    CHECK(!bm.empty());
    CHECK(bm.lowest_set() == 0);
    CHECK(bm.highest_set() == 65535);
    CHECK(bm.next_set(0) == 63);
    CHECK(bm.next_set(63) == 64);
    CHECK(bm.next_set(64) == 4095);
    CHECK(bm.next_set(4095) == 4096);
    CHECK(bm.next_set(4096) == 65535);
    CHECK(bm.next_set(65535) == lob::kInvalidIndex);

    CHECK(bm.prev_set(65535) == 4096);
    CHECK(bm.prev_set(4096) == 4095);
    CHECK(bm.prev_set(4095) == 64);
    CHECK(bm.prev_set(64) == 63);
    CHECK(bm.prev_set(63) == 0);
    CHECK(bm.prev_set(0) == lob::kInvalidIndex);

    bm.reset(65535);
    CHECK(bm.highest_set() == 4096);
    bm.reset(0);
    CHECK(bm.lowest_set() == 63);

    bm.reset(63);
    bm.reset(64);
    bm.reset(4095);
    bm.reset(4096);
    CHECK(bm.empty());
    CHECK(bm.highest_set() == lob::kInvalidIndex);
    CHECK(bm.lowest_set() == lob::kInvalidIndex);
}

void test_price_time_priority_and_partial_fills() {
    auto rec = std::make_unique<TestRecorder>();
    auto book = std::make_unique<TestBook>(rec.get());

    // Three asks at the same price (1010) arrive in FIFO order: 1, 2, 3.
    CHECK(book->add_order({1, 10, 1010, 100, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({2, 11, 1010, 200, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({3, 12, 1010, 300, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);

    auto q3 = book->queue_position(3);
    CHECK(q3.has_value());
    CHECK(q3->volume_ahead == 300);
    CHECK(q3->orders_ahead == 2);
    CHECK(q3->level_total_volume == 600);

    // Incoming buy for 150 consumes order 1 (100) completely and partially fills order 2 (50).
    auto res = book->add_order({4, 20, 1010, 150, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
    CHECK(res.status == lob::OrderStatus::Filled);
    CHECK(res.filled_quantity == 150);
    CHECK(res.leaves_quantity == 0);
    CHECK(res.trades_executed == 2);

    CHECK(rec->trade_count == 2);
    CHECK(rec->trades[0].resting_order_id == 1 && rec->trades[0].quantity == 100 && rec->trades[0].price == 1010);
    CHECK(rec->trades[1].resting_order_id == 2 && rec->trades[1].quantity == 50  && rec->trades[1].price == 1010);

    CHECK(!book->has_order(1));
    CHECK(book->order_quantity(2) == 150);
    CHECK(book->order_quantity(3) == 300);
    CHECK(book->level_volume(lob::OrderSide::Sell, 1010) == 450);

    auto q3_after = book->queue_position(3);
    CHECK(q3_after.has_value());
    CHECK(q3_after->volume_ahead == 150);
    CHECK(q3_after->orders_ahead == 1);
}

void test_multi_level_sweep_and_resting_remainder() {
    auto rec = std::make_unique<TestRecorder>();
    auto book = std::make_unique<TestBook>(rec.get());

    CHECK(book->add_order({10, 1, 1005, 50, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({11, 1, 1007, 60, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({12, 1, 1010, 70, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);

    // Aggressive buy at 1008 for 140 sweeps 1005 (50) and 1007 (60), then rests 30 at 1008.
    auto res = book->add_order({20, 2, 1008, 140, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
    CHECK(res.status == lob::OrderStatus::PartiallyFilled);
    CHECK(res.filled_quantity == 110);
    CHECK(res.leaves_quantity == 30);
    CHECK(res.trades_executed == 2);

    CHECK(book->best_bid() == 1008);
    CHECK(book->best_bid_volume() == 30);
    CHECK(book->best_ask() == 1010);
    CHECK(book->best_ask_volume() == 70);
    CHECK(book->spread() == 2);
}

void test_ioc_fok_and_market_orders() {
    auto rec = std::make_unique<TestRecorder>();
    auto book = std::make_unique<TestBook>(rec.get());

    CHECK(book->add_order({1, 1, 1020, 40, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({2, 1, 1025, 60, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);

    // FOK too large at limit 1020 (only 40 available, needs 50) -> rejected with zero mutations.
    auto fok_fail = book->add_order({3, 2, 1020, 50, lob::OrderSide::Buy, lob::OrderType::FOK, lob::TimeInForce::FOK});
    CHECK(fok_fail.status == lob::OrderStatus::RejectedFOK);
    CHECK(fok_fail.filled_quantity == 0);
    CHECK(book->best_ask() == 1020 && book->best_ask_volume() == 40);
    CHECK(rec->trade_count == 0);

    // IOC partial fill: requests 60 at 1020, fills 40, cancels 20 without resting.
    auto ioc_res = book->add_order({4, 2, 1020, 60, lob::OrderSide::Buy, lob::OrderType::IOC, lob::TimeInForce::IOC});
    CHECK(ioc_res.status == lob::OrderStatus::PartiallyFilled);
    CHECK(ioc_res.filled_quantity == 40);
    CHECK(ioc_res.leaves_quantity == 0);
    CHECK(!book->best_bid().has_value());
    CHECK(book->best_ask() == 1025);

    // FOK exact match across resting ask at 1025 -> fills 60.
    auto fok_ok = book->add_order({5, 2, 1030, 60, lob::OrderSide::Buy, lob::OrderType::FOK, lob::TimeInForce::FOK});
    CHECK(fok_ok.status == lob::OrderStatus::Filled);
    CHECK(fok_ok.filled_quantity == 60);
    CHECK(!book->best_ask().has_value());

    // Market order against empty book cancels cleanly.
    auto mkt_empty = book->add_order({6, 2, 0, 100, lob::OrderSide::Buy, lob::OrderType::Market, lob::TimeInForce::IOC});
    CHECK(mkt_empty.status == lob::OrderStatus::Cancelled);
    CHECK(mkt_empty.filled_quantity == 0);

    // Market order sweeps across multiple price levels without resting remainder.
    CHECK(book->add_order({7, 1, 1005, 25, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({8, 1, 1002, 25, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    auto mkt_sell = book->add_order({9, 2, 0, 80, lob::OrderSide::Sell, lob::OrderType::Market, lob::TimeInForce::IOC});
    CHECK(mkt_sell.status == lob::OrderStatus::PartiallyFilled);
    CHECK(mkt_sell.filled_quantity == 50);
    CHECK(mkt_sell.leaves_quantity == 0);
    CHECK(!book->best_bid().has_value());
    CHECK(!book->best_ask().has_value());
}

void test_modify_priority_preservation_and_reset() {
    auto rec = std::make_unique<TestRecorder>();
    auto book = std::make_unique<TestBook>(rec.get());

    CHECK(book->add_order({1, 1, 1050, 100, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({2, 2, 1050, 100, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({3, 3, 1050, 100, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);

    // Size-down on order 1 keeps it at the FRONT of the queue.
    auto mod_down = book->modify_order(1, 1050, 40);
    CHECK(mod_down.status == lob::OrderStatus::Modified);
    CHECK(book->queue_position(1)->orders_ahead == 0);
    CHECK(book->queue_position(1)->volume_ahead == 0);
    CHECK(book->queue_position(2)->volume_ahead == 40);

    // Size-up on order 1 resets its FIFO priority to the BACK of the queue.
    auto mod_up = book->modify_order(1, 1050, 120);
    CHECK(mod_up.status == lob::OrderStatus::Modified);
    CHECK(book->queue_position(2)->orders_ahead == 0);
    CHECK(book->queue_position(3)->orders_ahead == 1);
    CHECK(book->queue_position(1)->orders_ahead == 2);
    CHECK(book->queue_position(1)->volume_ahead == 200);

    // Price change moves order 2 to a new price level (and crosses if matching).
    auto mod_px = book->modify_order(2, 1052, 100);
    CHECK(mod_px.status == lob::OrderStatus::Modified);
    CHECK(book->best_bid() == 1052);
    CHECK(book->level_volume(lob::OrderSide::Buy, 1050) == 220);

    // Modify to zero cancels the order.
    auto mod_zero = book->modify_order(2, 1052, 0);
    CHECK(mod_zero.status == lob::OrderStatus::Cancelled);
    CHECK(book->best_bid() == 1050);
    CHECK(!book->has_order(2));
}

void test_self_trade_prevention() {
    {
        auto book = std::make_unique<lob::LimitOrderBook<StpCancelRestingCfg>>();
        CHECK(book->add_order({1, 42, 1010, 50, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
        CHECK(book->add_order({2, 99, 1010, 50, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);

        // Trader 42 buys 50 at 1010: cancels resting order 1 (trader 42), trades with order 2 (trader 99).
        auto res = book->add_order({3, 42, 1010, 50, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
        CHECK(res.status == lob::OrderStatus::Filled);
        CHECK(res.filled_quantity == 50);
        CHECK(res.trades_executed == 1);
        CHECK(!book->has_order(1));
        CHECK(!book->has_order(2));
    }
    {
        auto book = std::make_unique<lob::LimitOrderBook<StpCancelAggCfg>>();
        CHECK(book->add_order({1, 42, 1010, 50, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
        auto res = book->add_order({2, 42, 1010, 50, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
        CHECK(res.status == lob::OrderStatus::RejectedSTP);
        CHECK(book->has_order(1));
        CHECK(!book->has_order(2));
    }
    {
        auto book = std::make_unique<lob::LimitOrderBook<StpCancelBothCfg>>();
        CHECK(book->add_order({1, 42, 1010, 50, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
        auto res = book->add_order({2, 42, 1010, 50, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
        CHECK(res.status == lob::OrderStatus::RejectedSTP);
        CHECK(!book->has_order(1));
        CHECK(!book->has_order(2));
    }
}

void test_pool_exhaustion_and_reuse() {
    auto book = std::make_unique<lob::LimitOrderBook<SmallPoolCfg>>();
    CHECK(book->add_order({1, 1, 1000, 10, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({2, 1, 1001, 10, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({3, 1, 1002, 10, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({4, 1, 1003, 10, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);

    // 5th resting order hits pool exhaustion cleanly.
    auto full_res = book->add_order({5, 1, 1004, 10, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
    CHECK(full_res.status == lob::OrderStatus::RejectedPoolFull);

    // Cancel frees a slot back onto the intrusive free-list, allowing reuse.
    CHECK(book->cancel_order(2).status == lob::OrderStatus::Cancelled);
    auto reuse_res = book->add_order({6, 1, 1005, 10, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
    CHECK(reuse_res.status == lob::OrderStatus::Accepted);
    CHECK(book->active_order_count() == 4);
    CHECK(book->pool_high_water_mark() == 4);
}

void test_microstructure_analytics() {
    auto book = std::make_unique<TestBook>();
    CHECK(!book->spread().has_value());
    CHECK(!book->microprice_ticks().has_value());
    CHECK(!book->order_book_imbalance(1).has_value());

    CHECK(book->add_order({1, 1, 1002, 300, lob::OrderSide::Buy,  lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({2, 1, 1000, 100, lob::OrderSide::Buy,  lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({3, 2, 1006, 100, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);
    CHECK(book->add_order({4, 2, 1008, 100, lob::OrderSide::Sell, lob::OrderType::Limit, lob::TimeInForce::GTC}).status == lob::OrderStatus::Accepted);

    CHECK(book->spread() == 4);
    CHECK(book->mid_price_twice_ticks() == 2008);
    CHECK(approx_eq(*book->mid_price_ticks(), 1004.0));
    // Microprice = (1002*100 + 1006*300) / 400 = (100200 + 301800) / 400 = 1005.0
    CHECK(approx_eq(*book->microprice_ticks(), 1005.0));
    // L1 imbalance = (300 - 100) / 400 = +0.5
    CHECK(approx_eq(*book->order_book_imbalance(1), 0.5));
    // L2 imbalance = (400 - 200) / 600 = +1/3
    CHECK(approx_eq(*book->order_book_imbalance(2), 1.0 / 3.0));
}

void test_zero_heap_allocations_hot_path() {
    auto rec = std::make_unique<TestRecorder>();
    auto book = std::make_unique<TestBook>(rec.get());

    g_alloc_count.store(0, std::memory_order_relaxed);
    g_track_allocations.store(true, std::memory_order_relaxed);

    for (lob::OrderId id = 1; id <= 500; ++id) {
        const auto side = (id & 1U) ? lob::OrderSide::Buy : lob::OrderSide::Sell;
        const auto px = side == lob::OrderSide::Buy
            ? static_cast<lob::PriceTick>(1050 - (id % 20))
            : static_cast<lob::PriceTick>(1052 + (id % 20));
        (void)book->add_order({id, static_cast<lob::TraderId>(id % 5), px, 50, side, lob::OrderType::Limit, lob::TimeInForce::GTC});
    }
    for (lob::OrderId id = 1; id <= 250; ++id) {
        (void)book->modify_order(id, *book->order_price(id), 25);
    }
    // Crossing sweep
    (void)book->add_order({9999, 77, 1075, 5000, lob::OrderSide::Buy, lob::OrderType::Limit, lob::TimeInForce::GTC});
    // Cancel remaining
    for (lob::OrderId id = 1; id <= 500; ++id) {
        (void)book->cancel_order(id);
    }

    g_track_allocations.store(false, std::memory_order_relaxed);
    CHECK(g_alloc_count.load(std::memory_order_relaxed) == 0);
}

} // namespace

int main() {
    test_hierarchical_bitmap();
    test_price_time_priority_and_partial_fills();
    test_multi_level_sweep_and_resting_remainder();
    test_ioc_fok_and_market_orders();
    test_modify_priority_preservation_and_reset();
    test_self_trade_prevention();
    test_pool_exhaustion_and_reuse();
    test_microstructure_analytics();
    test_zero_heap_allocations_hot_path();

    if (g_failures == 0) {
        std::cout << "[PASS] All 9 deterministic LOB unit test suites passed (0 failures, 0 hot-path allocs).\n";
        return 0;
    }
    std::cerr << "[FAIL] " << g_failures << " assertions failed.\n";
    return 1;
}
