#include <lob/order_book.hpp>

#include <cmath>
#include <cstdint>
#include <deque>
#include <functional>
#include <iostream>
#include <map>
#include <memory>
#include <optional>
#include <random>
#include <unordered_map>
#include <vector>

namespace {

// Crystal-clear, obviously-correct reference implementation using std::map + std::deque.
class NaiveReferenceBook {
public:
    struct RefOrder {
        lob::OrderId   order_id;
        lob::TraderId  trader_id;
        lob::PriceTick price;
        lob::Quantity  quantity;
        lob::OrderSide side;
    };

    lob::PriceTick min_tick_;
    lob::PriceTick max_tick_;

    std::map<lob::PriceTick, std::deque<RefOrder>, std::greater<lob::PriceTick>> bids_;
    std::map<lob::PriceTick, std::deque<RefOrder>, std::less<lob::PriceTick>>    asks_;
    std::unordered_map<lob::OrderId, std::pair<lob::OrderSide, lob::PriceTick>> index_;
    std::vector<lob::TradeEvent> trades_;

    lob::Quantity total_bid_vol_ = 0;
    lob::Quantity total_ask_vol_ = 0;

    NaiveReferenceBook(lob::PriceTick min_tick, lob::PriceTick max_tick)
        : min_tick_(min_tick), max_tick_(max_tick) {}

    void clear_trades() { trades_.clear(); }

    bool can_fill_completely(lob::OrderSide side, lob::PriceTick limit_px, bool is_market, lob::Quantity target) const {
        lob::Quantity avail = 0;
        if (side == lob::OrderSide::Buy) {
            for (const auto& [px, q] : asks_) {
                if (!is_market && px > limit_px) break;
                for (const auto& o : q) {
                    avail += o.quantity;
                    if (avail >= target) return true;
                }
            }
        } else {
            for (const auto& [px, q] : bids_) {
                if (!is_market && px < limit_px) break;
                for (const auto& o : q) {
                    avail += o.quantity;
                    if (avail >= target) return true;
                }
            }
        }
        return false;
    }

    lob::OrderResult add_order(const lob::OrderRequest& req) {
        lob::OrderResult res{};
        if (req.quantity == 0 || req.order_id == lob::kInvalidOrderId) {
            res.status = lob::OrderStatus::RejectedInvalid;
            return res;
        }
        const bool is_market = (req.type == lob::OrderType::Market);
        const bool is_fok    = (req.type == lob::OrderType::FOK || req.tif == lob::TimeInForce::FOK);
        const bool is_ioc    = (req.type == lob::OrderType::IOC || req.tif == lob::TimeInForce::IOC);

        if (!is_market && (req.price < min_tick_ || req.price > max_tick_)) {
            res.status = lob::OrderStatus::RejectedOutOfRange;
            return res;
        }
        if (index_.count(req.order_id) > 0) {
            res.status = lob::OrderStatus::RejectedDuplicate;
            return res;
        }
        if (is_fok && !can_fill_completely(req.side, req.price, is_market, req.quantity)) {
            res.status = lob::OrderStatus::RejectedFOK;
            return res;
        }

        lob::Quantity remaining = req.quantity;
        if (req.side == lob::OrderSide::Buy) {
            while (remaining > 0 && !asks_.empty()) {
                auto it = asks_.begin();
                if (!is_market && it->first > req.price) break;
                auto& dq = it->second;
                while (remaining > 0 && !dq.empty()) {
                    auto& resting = dq.front();
                    const lob::Quantity fill = std::min(remaining, resting.quantity);
                    trades_.push_back({resting.order_id, req.order_id, resting.price, fill, req.side, 0});
                    remaining -= fill;
                    res.filled_quantity += fill;
                    ++res.trades_executed;
                    total_ask_vol_ -= fill;
                    resting.quantity -= fill;
                    if (resting.quantity == 0) {
                        index_.erase(resting.order_id);
                        dq.pop_front();
                    }
                }
                if (dq.empty()) asks_.erase(it);
            }
        } else {
            while (remaining > 0 && !bids_.empty()) {
                auto it = bids_.begin();
                if (!is_market && it->first < req.price) break;
                auto& dq = it->second;
                while (remaining > 0 && !dq.empty()) {
                    auto& resting = dq.front();
                    const lob::Quantity fill = std::min(remaining, resting.quantity);
                    trades_.push_back({resting.order_id, req.order_id, resting.price, fill, req.side, 0});
                    remaining -= fill;
                    res.filled_quantity += fill;
                    ++res.trades_executed;
                    total_bid_vol_ -= fill;
                    resting.quantity -= fill;
                    if (resting.quantity == 0) {
                        index_.erase(resting.order_id);
                        dq.pop_front();
                    }
                }
                if (dq.empty()) bids_.erase(it);
            }
        }

        if (remaining == 0) {
            res.status = lob::OrderStatus::Filled;
            return res;
        }
        if (is_market || is_ioc || is_fok) {
            res.status = res.filled_quantity > 0 ? lob::OrderStatus::PartiallyFilled : lob::OrderStatus::Cancelled;
            return res;
        }

        RefOrder ro{req.order_id, req.trader_id, req.price, remaining, req.side};
        if (req.side == lob::OrderSide::Buy) {
            bids_[req.price].push_back(ro);
            total_bid_vol_ += remaining;
        } else {
            asks_[req.price].push_back(ro);
            total_ask_vol_ += remaining;
        }
        index_[req.order_id] = {req.side, req.price};
        res.leaves_quantity = remaining;
        res.status = res.filled_quantity > 0 ? lob::OrderStatus::PartiallyFilled : lob::OrderStatus::Accepted;
        return res;
    }

    lob::OrderResult cancel_order(lob::OrderId id) {
        lob::OrderResult res{};
        auto idx_it = index_.find(id);
        if (idx_it == index_.end()) {
            res.status = lob::OrderStatus::RejectedNotFound;
            return res;
        }
        const auto [side, px] = idx_it->second;
        index_.erase(idx_it);

        if (side == lob::OrderSide::Buy) {
            auto map_it = bids_.find(px);
            auto& dq = map_it->second;
            for (auto it = dq.begin(); it != dq.end(); ++it) {
                if (it->order_id == id) {
                    total_bid_vol_ -= it->quantity;
                    dq.erase(it);
                    break;
                }
            }
            if (dq.empty()) bids_.erase(map_it);
        } else {
            auto map_it = asks_.find(px);
            auto& dq = map_it->second;
            for (auto it = dq.begin(); it != dq.end(); ++it) {
                if (it->order_id == id) {
                    total_ask_vol_ -= it->quantity;
                    dq.erase(it);
                    break;
                }
            }
            if (dq.empty()) asks_.erase(map_it);
        }
        res.status = lob::OrderStatus::Cancelled;
        return res;
    }

    lob::OrderResult modify_order(lob::OrderId id, lob::PriceTick new_px, lob::Quantity new_qty) {
        lob::OrderResult res{};
        auto idx_it = index_.find(id);
        if (idx_it == index_.end()) {
            res.status = lob::OrderStatus::RejectedNotFound;
            return res;
        }
        if (new_qty == 0) {
            return cancel_order(id);
        }
        if (new_px < min_tick_ || new_px > max_tick_) {
            res.status = lob::OrderStatus::RejectedOutOfRange;
            return res;
        }

        const auto [side, old_px] = idx_it->second;
        auto find_ref = [&]() -> RefOrder* {
            if (side == lob::OrderSide::Buy) {
                for (auto& o : bids_.at(old_px)) if (o.order_id == id) return &o;
            } else {
                for (auto& o : asks_.at(old_px)) if (o.order_id == id) return &o;
            }
            return nullptr;
        };

        RefOrder* o = find_ref();
        if (new_px == old_px && new_qty <= o->quantity) {
            if (new_qty < o->quantity) {
                const lob::Quantity delta = o->quantity - new_qty;
                o->quantity = new_qty;
                if (side == lob::OrderSide::Buy) total_bid_vol_ -= delta;
                else total_ask_vol_ -= delta;
            }
            res.status = lob::OrderStatus::Modified;
            res.leaves_quantity = new_qty;
            return res;
        }

        const lob::TraderId trader = o->trader_id;
        (void)cancel_order(id);
        auto sub = add_order({id, trader, new_px, new_qty, side, lob::OrderType::Limit, lob::TimeInForce::GTC});
        if (sub.status == lob::OrderStatus::Accepted) sub.status = lob::OrderStatus::Modified;
        return sub;
    }

    std::optional<lob::PriceTick> best_bid() const {
        if (bids_.empty()) return std::nullopt;
        return bids_.begin()->first;
    }

    std::optional<lob::PriceTick> best_ask() const {
        if (asks_.empty()) return std::nullopt;
        return asks_.begin()->first;
    }

    std::optional<double> microprice_ticks() const {
        if (bids_.empty() || asks_.empty()) return std::nullopt;
        const lob::PriceTick bb = bids_.begin()->first;
        const lob::PriceTick ba = asks_.begin()->first;
        lob::Quantity bv = 0, av = 0;
        for (const auto& o : bids_.begin()->second) bv += o.quantity;
        for (const auto& o : asks_.begin()->second) av += o.quantity;
        if (bv + av == 0) return std::nullopt;
        const long double num = static_cast<long double>(bb) * static_cast<long double>(av)
                              + static_cast<long double>(ba) * static_cast<long double>(bv);
        return static_cast<double>(num / static_cast<long double>(bv + av));
    }
};

} // namespace

int main() {
    constexpr std::size_t kIterations = 500000;
    constexpr lob::PriceTick kMinTick = 10000;
    constexpr std::size_t kNumTicks = 65536;
    constexpr lob::PriceTick kMaxTick = kMinTick + static_cast<lob::PriceTick>(kNumTicks) - 1;

    using FuzzConfig   = lob::BookConfig<kMinTick, kNumTicks, 65536, 131072, lob::SelfTradePrevention::None>;
    using FuzzRecorder = lob::RecordingEventListener<8192, 16384>;
    using FastBook     = lob::LimitOrderBook<FuzzConfig, FuzzRecorder>;

    auto rec  = std::make_unique<FuzzRecorder>();
    auto fast = std::make_unique<FastBook>(rec.get());
    NaiveReferenceBook ref(kMinTick, kMaxTick);

    std::mt19937_64 rng(0xC0FFEE123456789BULL);
    std::uniform_int_distribution<int> op_dist(0, 99);
    std::uniform_int_distribution<int> side_dist(0, 1);
    std::uniform_int_distribution<lob::PriceTick> bid_px_dist(10000, 15100);
    std::uniform_int_distribution<lob::PriceTick> ask_px_dist(14900, 20000);
    std::uniform_int_distribution<lob::PriceTick> tight_px_dist(14960, 15040);
    std::uniform_int_distribution<lob::Quantity> qty_dist(1, 250);
    std::uniform_int_distribution<lob::Quantity> sweep_qty_dist(50, 900);

    std::vector<lob::OrderId> active_ids;
    active_ids.reserve(kIterations);

    lob::OrderId next_id = 1;
    std::size_t total_trades = 0;
    std::size_t cancels = 0;
    std::size_t modifies = 0;
    std::size_t inserts = 0;
    std::size_t sweeps = 0;

    for (std::size_t step = 0; step < kIterations; ++step) {
        rec->clear();
        ref.clear_trades();

        const int op = op_dist(rng);
        lob::OrderResult r_fast{};
        lob::OrderResult r_ref{};

        if (op < 52 || active_ids.empty()) {
            // Limit order: mix of wide passive levels (multi-word bitmap stress) and tight crossing prices.
            lob::OrderRequest req{};
            req.order_id  = next_id++;
            req.trader_id = static_cast<lob::TraderId>(rng() & 0xFFU);
            req.side      = side_dist(rng) ? lob::OrderSide::Buy : lob::OrderSide::Sell;
            req.price     = (rng() % 3 == 0)
                ? tight_px_dist(rng)
                : (req.side == lob::OrderSide::Buy ? bid_px_dist(rng) : ask_px_dist(rng));
            req.quantity  = qty_dist(rng);
            req.type      = lob::OrderType::Limit;
            req.tif       = lob::TimeInForce::GTC;

            r_fast = fast->add_order(req);
            r_ref  = ref.add_order(req);
            if (r_fast.leaves_quantity > 0) {
                active_ids.push_back(req.order_id);
            }
            ++inserts;
        } else if (op < 76) {
            // Cancel random previously inserted order (includes stale IDs for NotFound coverage).
            const std::size_t pick = rng() % active_ids.size();
            const lob::OrderId id = active_ids[pick];
            active_ids[pick] = active_ids.back();
            active_ids.pop_back();

            r_fast = fast->cancel_order(id);
            r_ref  = ref.cancel_order(id);
            ++cancels;
        } else if (op < 92) {
            // Modify order (size-down, size-up, price change, or qty=0 cancel).
            const std::size_t pick = rng() % active_ids.size();
            const lob::OrderId id = active_ids[pick];
            const lob::PriceTick new_px = (rng() % 3 == 0)
                ? tight_px_dist(rng)
                : (ref.index_.count(id) ? ref.index_[id].second : tight_px_dist(rng));
            const lob::Quantity new_qty = (rng() % 10 == 0) ? 0 : qty_dist(rng);

            r_fast = fast->modify_order(id, new_px, new_qty);
            r_ref  = ref.modify_order(id, new_px, new_qty);
            if (r_fast.leaves_quantity == 0) {
                active_ids[pick] = active_ids.back();
                active_ids.pop_back();
            }
            ++modifies;
        } else if (op < 97) {
            // IOC or FOK aggressive order.
            const bool is_fok = (rng() % 2 == 0);
            lob::OrderRequest req{};
            req.order_id  = next_id++;
            req.trader_id = static_cast<lob::TraderId>(rng() & 0xFFU);
            req.side      = side_dist(rng) ? lob::OrderSide::Buy : lob::OrderSide::Sell;
            req.price     = tight_px_dist(rng);
            req.quantity  = qty_dist(rng);
            req.type      = is_fok ? lob::OrderType::FOK : lob::OrderType::IOC;
            req.tif       = is_fok ? lob::TimeInForce::FOK : lob::TimeInForce::IOC;

            r_fast = fast->add_order(req);
            r_ref  = ref.add_order(req);
            ++sweeps;
        } else {
            // Market sweep across multiple levels.
            lob::OrderRequest req{};
            req.order_id  = next_id++;
            req.trader_id = static_cast<lob::TraderId>(rng() & 0xFFU);
            req.side      = side_dist(rng) ? lob::OrderSide::Buy : lob::OrderSide::Sell;
            req.price     = 0;
            req.quantity  = sweep_qty_dist(rng);
            req.type      = lob::OrderType::Market;
            req.tif       = lob::TimeInForce::IOC;

            r_fast = fast->add_order(req);
            r_ref  = ref.add_order(req);
            ++sweeps;
        }

        // Assert identical OrderResult.
        if (r_fast.status != r_ref.status ||
            r_fast.filled_quantity != r_ref.filled_quantity ||
            r_fast.leaves_quantity != r_ref.leaves_quantity ||
            r_fast.trades_executed != r_ref.trades_executed) {
            std::cerr << "[FAIL] Step " << step << ": OrderResult mismatch\n";
            return 1;
        }

        // Assert bit-for-bit identical trade logs.
        if (rec->dropped_trades != 0 || rec->trade_count != ref.trades_.size()) {
            std::cerr << "[FAIL] Step " << step << ": trade count mismatch fast="
                      << rec->trade_count << " ref=" << ref.trades_.size() << '\n';
            return 1;
        }
        for (std::size_t i = 0; i < rec->trade_count; ++i) {
            const auto& a = rec->trades[i];
            const auto& b = ref.trades_[i];
            if (a.resting_order_id != b.resting_order_id ||
                a.aggressing_order_id != b.aggressing_order_id ||
                a.price != b.price ||
                a.quantity != b.quantity ||
                a.aggressor_side != b.aggressor_side) {
                std::cerr << "[FAIL] Step " << step << ": trade[" << i << "] mismatch\n";
                return 1;
            }
        }
        total_trades += rec->trade_count;

        // Assert identical best bid / ask, total volumes, and active order count.
        if (fast->best_bid() != ref.best_bid() || fast->best_ask() != ref.best_ask()) {
            std::cerr << "[FAIL] Step " << step << ": top-of-book mismatch\n";
            return 1;
        }
        if (fast->total_bid_volume() != ref.total_bid_vol_ ||
            fast->total_ask_volume() != ref.total_ask_vol_) {
            std::cerr << "[FAIL] Step " << step << ": total volume mismatch\n";
            return 1;
        }
        if (fast->active_order_count() != ref.index_.size()) {
            std::cerr << "[FAIL] Step " << step << ": active order count mismatch\n";
            return 1;
        }

        // Assert bit-for-bit identical microprice.
        const auto mp_fast = fast->microprice_ticks();
        const auto mp_ref  = ref.microprice_ticks();
        if (mp_fast.has_value() != mp_ref.has_value()) {
            std::cerr << "[FAIL] Step " << step << ": microprice presence mismatch\n";
            return 1;
        }
        if (mp_fast.has_value() && *mp_fast != *mp_ref) {
            std::cerr << "[FAIL] Step " << step << ": microprice mismatch fast="
                      << *mp_fast << " ref=" << *mp_ref << '\n';
            return 1;
        }
    }

    std::cout << "[PASS] Differential Fuzz Test: " << kIterations << " ops matched 100% bit-for-bit!\n"
              << "       inserts=" << inserts << " cancels=" << cancels
              << " modifies=" << modifies << " sweeps=" << sweeps
              << " total_trades=" << total_trades
              << " pool_hwm=" << fast->pool_high_water_mark() << '\n';
    return 0;
}
