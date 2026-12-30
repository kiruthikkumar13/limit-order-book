#pragma once

#include "event_listener.hpp"
#include "flat_order_map.hpp"
#include "object_pool.hpp"
#include "price_bitmap.hpp"
#include "types.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>
#include <utility>

namespace lob {

template <PriceTick MinTick = 0,
          std::size_t NumTicks = 65536,
          std::size_t MaxOrders = 65536,
          std::size_t MapCapacityPow2 = 131072,
          SelfTradePrevention STP = SelfTradePrevention::None>
struct BookConfig {
    static constexpr PriceTick min_tick = MinTick;
    static constexpr PriceTick max_tick = MinTick + static_cast<PriceTick>(NumTicks) - 1;
    static constexpr std::size_t num_ticks = NumTicks;
    static constexpr std::size_t max_orders = MaxOrders;
    static constexpr std::size_t map_capacity = MapCapacityPow2;
    static constexpr SelfTradePrevention stp_mode = STP;

    static_assert(MapCapacityPow2 >= MaxOrders * 2,
                  "MapCapacityPow2 must be at least 2x MaxOrders to guarantee <= 0.5 load factor");
};

using DefaultBookConfig = BookConfig<0, 65536, 65536, 131072, SelfTradePrevention::None>;

// Single-threaded, zero-allocation, cache-conscious Limit Order Book & Matching Engine.
// Strict price-time (FIFO) priority with:
//   - O(1) hierarchical bitmap best-bid / best-ask discovery
//   - O(1) intrusive doubly-linked list insert / unlink per price level
//   - O(1) tombstone-free flat hash map order lookup
//   - Zero heap allocations on the hot path (ObjectPool free-list)
template <typename Config = DefaultBookConfig,
          EventListener Listener = NullEventListener>
class LimitOrderBook {
public:
    using config_type   = Config;
    using listener_type = Listener;

    explicit LimitOrderBook(Listener* listener = nullptr) noexcept
        : listener_(listener) {}

    LimitOrderBook(const LimitOrderBook&) = delete;
    LimitOrderBook& operator=(const LimitOrderBook&) = delete;
    LimitOrderBook(LimitOrderBook&&) = delete;
    LimitOrderBook& operator=(LimitOrderBook&&) = delete;

    void set_listener(Listener* listener) noexcept {
        listener_ = listener;
    }

    void reset() noexcept {
        bid_levels_.fill(PriceLevel{});
        ask_levels_.fill(PriceLevel{});
        bid_bitmap_.clear();
        ask_bitmap_.clear();
        order_map_.clear();
        pool_.reset();
        best_bid_idx_ = kInvalidIndex;
        best_ask_idx_ = kInvalidIndex;
        total_bid_volume_ = 0;
        total_ask_volume_ = 0;
        sequence_ = 0;
    }

    // -------------------------------------------------------------------------
    // Core Order Entry API (Zero Heap Allocations)
    // -------------------------------------------------------------------------

    [[nodiscard]] OrderResult add_order(const OrderRequest& req) noexcept {
        OrderResult res{};

        if (req.quantity == 0 || req.order_id == kInvalidOrderId) [[unlikely]] {
            res.status = OrderStatus::RejectedInvalid;
            return res;
        }

        // Normalize effective order execution semantics.
        const bool is_market = (req.type == OrderType::Market);
        const bool is_fok    = (req.type == OrderType::FOK || req.tif == TimeInForce::FOK);
        const bool is_ioc    = (req.type == OrderType::IOC || req.tif == TimeInForce::IOC);

        if (!is_market && !price_in_range(req.price)) [[unlikely]] {
            res.status = OrderStatus::RejectedOutOfRange;
            return res;
        }

        // Enforce unique active OrderId (cannot duplicate an existing resting order).
        if (order_map_.find(req.order_id) != kInvalidIndex) [[unlikely]] {
            res.status = OrderStatus::RejectedDuplicate;
            return res;
        }

        const uint32_t limit_idx = is_market
            ? (req.side == OrderSide::Buy ? static_cast<uint32_t>(Config::num_ticks - 1) : 0U)
            : price_to_index(req.price);

        // Fill-or-Kill feasibility pre-check (mutates nothing on rejection).
        if (is_fok && !can_fill_completely(req.side, limit_idx, req.quantity, req.trader_id)) {
            res.status = OrderStatus::RejectedFOK;
            res.leaves_quantity = 0;
            return res;
        }

        // Execute against crossing resting liquidity on the opposite side.
        Quantity remaining = req.quantity;
        bool cancelled_by_stp = false;
        const uint64_t entry_seq = ++sequence_;

        match_against_opposite(req, limit_idx, remaining, res, cancelled_by_stp, entry_seq);

        if (cancelled_by_stp) {
            res.leaves_quantity = 0;
            res.status = (res.filled_quantity > 0)
                ? OrderStatus::PartiallyFilled
                : OrderStatus::RejectedSTP;
            return res;
        }

        // If completely filled, we are done.
        if (remaining == 0) {
            res.leaves_quantity = 0;
            res.status = OrderStatus::Filled;
            return res;
        }

        // Market, IOC, and FOK orders never rest on the book.
        if (is_market || is_ioc || is_fok) {
            res.leaves_quantity = 0;
            res.status = (res.filled_quantity > 0)
                ? OrderStatus::PartiallyFilled
                : OrderStatus::Cancelled;
            return res;
        }

        // Rest remaining quantity on the book.
        if (pool_.full() || order_map_.size() >= order_map_.max_load()) [[unlikely]] {
            res.leaves_quantity = 0;
            res.status = (res.filled_quantity > 0)
                ? OrderStatus::PartiallyFilled
                : OrderStatus::RejectedPoolFull;
            return res;
        }

        auto [node, pool_idx] = pool_.allocate();
        if (node == nullptr) [[unlikely]] {
            res.leaves_quantity = 0;
            res.status = (res.filled_quantity > 0)
                ? OrderStatus::PartiallyFilled
                : OrderStatus::RejectedPoolFull;
            return res;
        }

        node->order_id    = req.order_id;
        node->price       = req.price;
        node->quantity    = remaining;
        node->timestamp   = entry_seq;
        node->pool_index  = pool_idx;
        node->level_index = limit_idx;
        node->trader_id   = req.trader_id;
        node->side        = req.side;

        const bool inserted = order_map_.insert(req.order_id, pool_idx);
        (void)inserted; // Already checked uniqueness and max_load above.

        insert_resting_node(node, req.side, limit_idx);
        emit_book_update(req.order_id, req.price,
                         side_levels(req.side)[limit_idx].total_volume,
                         req.side, BookUpdateAction::Add, entry_seq);

        res.leaves_quantity = remaining;
        res.status = (res.filled_quantity > 0)
            ? OrderStatus::PartiallyFilled
            : OrderStatus::Accepted;
        return res;
    }

    // Strict O(1) cancel via flat hash map lookup + intrusive DLL unlink + O(1) bitmap update.
    [[nodiscard]] OrderResult cancel_order(OrderId order_id) noexcept {
        OrderResult res{};
        const uint32_t pool_idx = order_map_.find(order_id);
        if (pool_idx == kInvalidIndex) [[unlikely]] {
            res.status = OrderStatus::RejectedNotFound;
            return res;
        }

        OrderNode* node = pool_.get(pool_idx);
        const PriceTick price = node->price;
        const OrderSide side  = node->side;
        const uint32_t lvl_idx = node->level_index;

        remove_resting_node(node, side, lvl_idx);
        order_map_.erase(order_id);
        pool_.deallocate(pool_idx);

        const uint64_t seq = ++sequence_;
        emit_book_update(order_id, price,
                         side_levels(side)[lvl_idx].total_volume,
                         side, BookUpdateAction::Cancel, seq);

        res.status = OrderStatus::Cancelled;
        return res;
    }

    // Modify resting order:
    //   - Same price & quantity reduced: in-place update, PRESERVES FIFO queue priority (O(1)).
    //   - Price changed OR quantity increased: cancels & re-submits, RESETS FIFO queue priority.
    //   - New quantity == 0: cancels the order.
    [[nodiscard]] OrderResult modify_order(OrderId order_id,
                                           PriceTick new_price,
                                           Quantity new_quantity) noexcept {
        OrderResult res{};
        const uint32_t pool_idx = order_map_.find(order_id);
        if (pool_idx == kInvalidIndex) [[unlikely]] {
            res.status = OrderStatus::RejectedNotFound;
            return res;
        }

        if (new_quantity == 0) {
            return cancel_order(order_id);
        }

        if (!price_in_range(new_price)) [[unlikely]] {
            res.status = OrderStatus::RejectedOutOfRange;
            return res;
        }

        OrderNode* node = pool_.get(pool_idx);

        // In-place size-down (or identical no-op): preserves FIFO time priority.
        if (new_price == node->price && new_quantity <= node->quantity) {
            if (new_quantity < node->quantity) {
                const Quantity delta = node->quantity - new_quantity;
                node->quantity = new_quantity;
                auto& level = side_levels(node->side)[node->level_index];
                level.total_volume -= delta;
                if (node->side == OrderSide::Buy) {
                    total_bid_volume_ -= delta;
                } else {
                    total_ask_volume_ -= delta;
                }
                const uint64_t seq = ++sequence_;
                emit_book_update(order_id, node->price, level.total_volume,
                                 node->side, BookUpdateAction::Modify, seq);
            }
            res.status = OrderStatus::Modified;
            res.leaves_quantity = new_quantity;
            return res;
        }

        // Price change or size increase: loses FIFO queue priority and may immediately cross.
        const OrderSide side     = node->side;
        const TraderId trader_id = node->trader_id;
        const uint32_t old_lvl   = node->level_index;
        const PriceTick old_px   = node->price;

        remove_resting_node(node, side, old_lvl);
        order_map_.erase(order_id);
        pool_.deallocate(pool_idx);

        const uint64_t cancel_seq = ++sequence_;
        emit_book_update(order_id, old_px,
                         side_levels(side)[old_lvl].total_volume,
                         side, BookUpdateAction::Cancel, cancel_seq);

        OrderRequest reinsert{};
        reinsert.order_id  = order_id;
        reinsert.trader_id = trader_id;
        reinsert.price     = new_price;
        reinsert.quantity  = new_quantity;
        reinsert.side      = side;
        reinsert.type      = OrderType::Limit;
        reinsert.tif       = TimeInForce::GTC;

        OrderResult sub_res = add_order(reinsert);
        if (sub_res.status == OrderStatus::Accepted) {
            sub_res.status = OrderStatus::Modified;
        }
        return sub_res;
    }

    // -------------------------------------------------------------------------
    // Top-of-Book & Book Inspection (O(1))
    // -------------------------------------------------------------------------

    [[nodiscard]] std::optional<PriceTick> best_bid() const noexcept {
        if (best_bid_idx_ == kInvalidIndex) {
            return std::nullopt;
        }
        return index_to_price(best_bid_idx_);
    }

    [[nodiscard]] std::optional<PriceTick> best_ask() const noexcept {
        if (best_ask_idx_ == kInvalidIndex) {
            return std::nullopt;
        }
        return index_to_price(best_ask_idx_);
    }

    [[nodiscard]] Quantity best_bid_volume() const noexcept {
        return best_bid_idx_ == kInvalidIndex ? 0 : bid_levels_[best_bid_idx_].total_volume;
    }

    [[nodiscard]] Quantity best_ask_volume() const noexcept {
        return best_ask_idx_ == kInvalidIndex ? 0 : ask_levels_[best_ask_idx_].total_volume;
    }

    [[nodiscard]] Quantity level_volume(OrderSide side, PriceTick price) const noexcept {
        if (!price_in_range(price)) {
            return 0;
        }
        return side_levels_const(side)[price_to_index(price)].total_volume;
    }

    [[nodiscard]] uint32_t level_order_count(OrderSide side, PriceTick price) const noexcept {
        if (!price_in_range(price)) {
            return 0;
        }
        return side_levels_const(side)[price_to_index(price)].order_count;
    }

    [[nodiscard]] bool has_order(OrderId order_id) const noexcept {
        return order_map_.find(order_id) != kInvalidIndex;
    }

    [[nodiscard]] std::optional<Quantity> order_quantity(OrderId order_id) const noexcept {
        const uint32_t idx = order_map_.find(order_id);
        if (idx == kInvalidIndex) {
            return std::nullopt;
        }
        return pool_.get(idx)->quantity;
    }

    [[nodiscard]] std::optional<PriceTick> order_price(OrderId order_id) const noexcept {
        const uint32_t idx = order_map_.find(order_id);
        if (idx == kInvalidIndex) {
            return std::nullopt;
        }
        return pool_.get(idx)->price;
    }

    [[nodiscard]] Quantity total_bid_volume() const noexcept { return total_bid_volume_; }
    [[nodiscard]] Quantity total_ask_volume() const noexcept { return total_ask_volume_; }
    [[nodiscard]] std::size_t active_order_count() const noexcept { return pool_.size(); }
    [[nodiscard]] std::size_t pool_high_water_mark() const noexcept { return pool_.high_water_mark(); }
    [[nodiscard]] Timestamp current_sequence() const noexcept { return sequence_; }

    // -------------------------------------------------------------------------
    // Real-Time Market Microstructure Analytics
    // -------------------------------------------------------------------------

    // Bid-ask spread in integer ticks.
    [[nodiscard]] std::optional<PriceTick> spread() const noexcept {
        if (best_bid_idx_ == kInvalidIndex || best_ask_idx_ == kInvalidIndex) {
            return std::nullopt;
        }
        return index_to_price(best_ask_idx_) - index_to_price(best_bid_idx_);
    }

    // Exact 2x mid-price in integer ticks (zero floating-point representation error).
    [[nodiscard]] std::optional<PriceTick> mid_price_twice_ticks() const noexcept {
        if (best_bid_idx_ == kInvalidIndex || best_ask_idx_ == kInvalidIndex) {
            return std::nullopt;
        }
        return index_to_price(best_bid_idx_) + index_to_price(best_ask_idx_);
    }

    // Mid-price in ticks: (best_bid + best_ask) / 2.
    [[nodiscard]] std::optional<double> mid_price_ticks() const noexcept {
        if (best_bid_idx_ == kInvalidIndex || best_ask_idx_ == kInvalidIndex) {
            return std::nullopt;
        }
        return 0.5 * static_cast<double>(index_to_price(best_bid_idx_) + index_to_price(best_ask_idx_));
    }

    // Volume-Weighted Microprice:
    //   (best_bid * ask_vol + best_ask * bid_vol) / (bid_vol + ask_vol)
    // Uses 128-bit intermediate arithmetic to prevent integer overflow.
    [[nodiscard]] std::optional<double> microprice_ticks() const noexcept {
        if (best_bid_idx_ == kInvalidIndex || best_ask_idx_ == kInvalidIndex) {
            return std::nullopt;
        }
        const Quantity bid_vol = bid_levels_[best_bid_idx_].total_volume;
        const Quantity ask_vol = ask_levels_[best_ask_idx_].total_volume;
        const Quantity denom   = bid_vol + ask_vol;
        if (denom == 0) {
            return std::nullopt;
        }
        const PriceTick bid_px = index_to_price(best_bid_idx_);
        const PriceTick ask_px = index_to_price(best_ask_idx_);
#if defined(__SIZEOF_INT128__)
        __extension__ using i128 = __int128;
        const i128 num = static_cast<i128>(bid_px) * static_cast<i128>(ask_vol)
                       + static_cast<i128>(ask_px) * static_cast<i128>(bid_vol);
        return static_cast<double>(static_cast<long double>(num) / static_cast<long double>(denom));
#else
        const long double num = static_cast<long double>(bid_px) * static_cast<long double>(ask_vol)
                              + static_cast<long double>(ask_px) * static_cast<long double>(bid_vol);
        return static_cast<double>(num / static_cast<long double>(denom));
#endif
    }

    // Order Book Imbalance across top `depth_levels` non-empty price levels per side:
    //   OBI = (V_bid - V_ask) / (V_bid + V_ask)  in [-1.0, +1.0]
    // Runs in O(depth_levels) via hierarchical bitmap prev_set/next_set scans.
    [[nodiscard]] std::optional<double> order_book_imbalance(std::size_t depth_levels = 1) const noexcept {
        if (depth_levels == 0) {
            return std::nullopt;
        }
        Quantity v_bid = 0;
        uint32_t b_idx = best_bid_idx_;
        for (std::size_t d = 0; d < depth_levels && b_idx != kInvalidIndex; ++d) {
            v_bid += bid_levels_[b_idx].total_volume;
            b_idx = bid_bitmap_.prev_set(b_idx);
        }

        Quantity v_ask = 0;
        uint32_t a_idx = best_ask_idx_;
        for (std::size_t d = 0; d < depth_levels && a_idx != kInvalidIndex; ++d) {
            v_ask += ask_levels_[a_idx].total_volume;
            a_idx = ask_bitmap_.next_set(a_idx);
        }

        const Quantity denom = v_bid + v_ask;
        if (denom == 0) {
            return std::nullopt;
        }
        const long double diff = static_cast<long double>(v_bid) - static_cast<long double>(v_ask);
        return static_cast<double>(diff / static_cast<long double>(denom));
    }

    // Exact FIFO queue position (volume and order count strictly ahead) of a resting order.
    [[nodiscard]] std::optional<QueuePosition> queue_position(OrderId order_id) const noexcept {
        const uint32_t pool_idx = order_map_.find(order_id);
        if (pool_idx == kInvalidIndex) {
            return std::nullopt;
        }
        const OrderNode* target = pool_.get(pool_idx);
        const PriceLevel& level = side_levels_const(target->side)[target->level_index];

        Quantity vol_ahead = 0;
        std::size_t cnt_ahead = 0;
        for (const OrderNode* cur = level.head; cur != nullptr && cur != target; cur = cur->next) {
            vol_ahead += cur->quantity;
            ++cnt_ahead;
        }

        return QueuePosition{
            vol_ahead,
            cnt_ahead,
            level.total_volume,
            target->price,
            target->side
        };
    }

    // Iterates up to `max_levels` top non-empty levels in price-priority order.
    // Callback signature: void(PriceTick price, Quantity volume, uint32_t order_count)
    template <typename Fn>
    void for_each_level(OrderSide side, std::size_t max_levels, Fn&& fn) const noexcept {
        if (side == OrderSide::Buy) {
            uint32_t idx = best_bid_idx_;
            for (std::size_t i = 0; i < max_levels && idx != kInvalidIndex; ++i) {
                const auto& lvl = bid_levels_[idx];
                fn(index_to_price(idx), lvl.total_volume, lvl.order_count);
                idx = bid_bitmap_.prev_set(idx);
            }
        } else {
            uint32_t idx = best_ask_idx_;
            for (std::size_t i = 0; i < max_levels && idx != kInvalidIndex; ++i) {
                const auto& lvl = ask_levels_[idx];
                fn(index_to_price(idx), lvl.total_volume, lvl.order_count);
                idx = ask_bitmap_.next_set(idx);
            }
        }
    }

private:
    using LevelArray = std::array<PriceLevel, Config::num_ticks>;

    [[nodiscard]] static constexpr bool price_in_range(PriceTick price) noexcept {
        return price >= Config::min_tick && price <= Config::max_tick;
    }

    [[nodiscard]] static constexpr uint32_t price_to_index(PriceTick price) noexcept {
        return static_cast<uint32_t>(price - Config::min_tick);
    }

    [[nodiscard]] static constexpr PriceTick index_to_price(uint32_t idx) noexcept {
        return Config::min_tick + static_cast<PriceTick>(idx);
    }

    [[nodiscard]] LevelArray& side_levels(OrderSide side) noexcept {
        return side == OrderSide::Buy ? bid_levels_ : ask_levels_;
    }

    [[nodiscard]] const LevelArray& side_levels_const(OrderSide side) const noexcept {
        return side == OrderSide::Buy ? bid_levels_ : ask_levels_;
    }

    void insert_resting_node(OrderNode* node, OrderSide side, uint32_t lvl_idx) noexcept {
        if (side == OrderSide::Buy) {
            PriceLevel& level = bid_levels_[lvl_idx];
            const bool was_empty = level.empty();
            level.push_back(node);
            total_bid_volume_ += node->quantity;
            if (was_empty) {
                bid_bitmap_.set(lvl_idx);
                if (best_bid_idx_ == kInvalidIndex || lvl_idx > best_bid_idx_) {
                    best_bid_idx_ = lvl_idx;
                }
            }
        } else {
            PriceLevel& level = ask_levels_[lvl_idx];
            const bool was_empty = level.empty();
            level.push_back(node);
            total_ask_volume_ += node->quantity;
            if (was_empty) {
                ask_bitmap_.set(lvl_idx);
                if (best_ask_idx_ == kInvalidIndex || lvl_idx < best_ask_idx_) {
                    best_ask_idx_ = lvl_idx;
                }
            }
        }
    }

    void remove_resting_node(OrderNode* node, OrderSide side, uint32_t lvl_idx) noexcept {
        const Quantity qty = node->quantity;
        if (side == OrderSide::Buy) {
            PriceLevel& level = bid_levels_[lvl_idx];
            level.unlink(node);
            total_bid_volume_ -= qty;
            if (level.empty()) {
                bid_bitmap_.reset(lvl_idx);
                if (lvl_idx == best_bid_idx_) {
                    best_bid_idx_ = bid_bitmap_.highest_set();
                }
            }
        } else {
            PriceLevel& level = ask_levels_[lvl_idx];
            level.unlink(node);
            total_ask_volume_ -= qty;
            if (level.empty()) {
                ask_bitmap_.reset(lvl_idx);
                if (lvl_idx == best_ask_idx_) {
                    best_ask_idx_ = ask_bitmap_.lowest_set();
                }
            }
        }
    }

    [[nodiscard]] bool can_fill_completely(OrderSide agg_side,
                                           uint32_t limit_idx,
                                           Quantity target_qty,
                                           TraderId agg_trader) const noexcept {
        Quantity available = 0;
        if (agg_side == OrderSide::Buy) {
            uint32_t idx = best_ask_idx_;
            while (idx != kInvalidIndex && idx <= limit_idx) {
                const PriceLevel& lvl = ask_levels_[idx];
                if constexpr (Config::stp_mode == SelfTradePrevention::None) {
                    available += lvl.total_volume;
                    if (available >= target_qty) {
                        return true;
                    }
                } else {
                    for (const OrderNode* cur = lvl.head; cur != nullptr; cur = cur->next) {
                        if (cur->trader_id == agg_trader) {
                            if constexpr (Config::stp_mode == SelfTradePrevention::CancelAggressing ||
                                          Config::stp_mode == SelfTradePrevention::CancelBoth) {
                                return false;
                            }
                            continue;
                        }
                        available += cur->quantity;
                        if (available >= target_qty) {
                            return true;
                        }
                    }
                }
                idx = ask_bitmap_.next_set(idx);
            }
        } else {
            uint32_t idx = best_bid_idx_;
            while (idx != kInvalidIndex && idx >= limit_idx) {
                const PriceLevel& lvl = bid_levels_[idx];
                if constexpr (Config::stp_mode == SelfTradePrevention::None) {
                    available += lvl.total_volume;
                    if (available >= target_qty) {
                        return true;
                    }
                } else {
                    for (const OrderNode* cur = lvl.head; cur != nullptr; cur = cur->next) {
                        if (cur->trader_id == agg_trader) {
                            if constexpr (Config::stp_mode == SelfTradePrevention::CancelAggressing ||
                                          Config::stp_mode == SelfTradePrevention::CancelBoth) {
                                return false;
                            }
                            continue;
                        }
                        available += cur->quantity;
                        if (available >= target_qty) {
                            return true;
                        }
                    }
                }
                idx = bid_bitmap_.prev_set(idx);
            }
        }
        return false;
    }

    void match_against_opposite(const OrderRequest& req,
                                uint32_t limit_idx,
                                Quantity& remaining,
                                OrderResult& res,
                                bool& cancelled_by_stp,
                                Timestamp trade_seq) noexcept {
        const bool is_buy = (req.side == OrderSide::Buy);
        const OrderSide rest_side = opposite_side(req.side);
        LevelArray& opp_levels = is_buy ? ask_levels_ : bid_levels_;
        HierarchicalBitmap<Config::num_ticks>& opp_bitmap = is_buy ? ask_bitmap_ : bid_bitmap_;
        uint32_t& opp_best = is_buy ? best_ask_idx_ : best_bid_idx_;
        Quantity& opp_total_vol = is_buy ? total_ask_volume_ : total_bid_volume_;

        while (remaining > 0 && opp_best != kInvalidIndex) {
            const bool crosses = is_buy ? (opp_best <= limit_idx) : (opp_best >= limit_idx);
            if (!crosses) {
                break;
            }

            const uint32_t lvl_idx = opp_best;
            PriceLevel& level = opp_levels[lvl_idx];
            OrderNode* resting = level.head;

            while (remaining > 0 && resting != nullptr) {
                OrderNode* next_resting = resting->next;

                // Optional zero-overhead compile-time Self-Trade Prevention.
                if constexpr (Config::stp_mode != SelfTradePrevention::None) {
                    if (resting->trader_id == req.trader_id) [[unlikely]] {
                        if constexpr (Config::stp_mode == SelfTradePrevention::CancelResting) {
                            const OrderId rest_id = resting->order_id;
                            const PriceTick rest_px = resting->price;
                            const uint32_t rest_pool = resting->pool_index;
                            level.unlink(resting);
                            opp_total_vol -= resting->quantity;
                            order_map_.erase(rest_id);
                            pool_.deallocate(rest_pool);
                            emit_book_update(rest_id, rest_px, level.total_volume,
                                             rest_side, BookUpdateAction::Cancel, trade_seq);
                            resting = next_resting;
                            continue;
                        } else if constexpr (Config::stp_mode == SelfTradePrevention::CancelAggressing) {
                            cancelled_by_stp = true;
                            return;
                        } else if constexpr (Config::stp_mode == SelfTradePrevention::CancelBoth) {
                            const OrderId rest_id = resting->order_id;
                            const PriceTick rest_px = resting->price;
                            const uint32_t rest_pool = resting->pool_index;
                            const Quantity rest_qty = resting->quantity;
                            level.unlink(resting);
                            opp_total_vol -= rest_qty;
                            order_map_.erase(rest_id);
                            pool_.deallocate(rest_pool);
                            emit_book_update(rest_id, rest_px, level.total_volume,
                                             rest_side, BookUpdateAction::Cancel, trade_seq);
                            if (level.empty()) {
                                opp_bitmap.reset(lvl_idx);
                                opp_best = is_buy ? opp_bitmap.lowest_set() : opp_bitmap.highest_set();
                            }
                            cancelled_by_stp = true;
                            return;
                        }
                    }
                }

                const Quantity fill_qty = remaining < resting->quantity ? remaining : resting->quantity;
                const PriceTick trade_px = resting->price;
                const OrderId rest_id = resting->order_id;

                remaining -= fill_qty;
                res.filled_quantity += fill_qty;
                ++res.trades_executed;

                opp_total_vol -= fill_qty;
                if (fill_qty == resting->quantity) {
                    const uint32_t rest_pool = resting->pool_index;
                    level.unlink(resting);
                    order_map_.erase(rest_id);
                    pool_.deallocate(rest_pool);
                } else {
                    resting->quantity -= fill_qty;
                    level.total_volume -= fill_qty;
                }

                emit_trade(rest_id, req.order_id, trade_px, fill_qty, req.side, trade_seq);
                emit_book_update(rest_id, trade_px, level.total_volume,
                                 rest_side, BookUpdateAction::Fill, trade_seq);

                resting = next_resting;
            }

            if (level.empty()) {
                opp_bitmap.reset(lvl_idx);
                opp_best = is_buy ? opp_bitmap.lowest_set() : opp_bitmap.highest_set();
            }
        }
    }

    void emit_trade(OrderId resting_id,
                    OrderId aggressing_id,
                    PriceTick price,
                    Quantity qty,
                    OrderSide aggressor_side,
                    Timestamp seq) noexcept {
        if (listener_ != nullptr) {
            listener_->on_trade(TradeEvent{resting_id, aggressing_id, price, qty, aggressor_side, seq});
        }
    }

    void emit_book_update(OrderId order_id,
                          PriceTick price,
                          Quantity new_level_volume,
                          OrderSide side,
                          BookUpdateAction action,
                          Timestamp seq) noexcept {
        if (listener_ != nullptr) {
            listener_->on_book_update(BookUpdateEvent{order_id, price, new_level_volume, side, action, seq});
        }
    }

    alignas(64) LevelArray bid_levels_{};
    alignas(64) LevelArray ask_levels_{};
    HierarchicalBitmap<Config::num_ticks> bid_bitmap_{};
    HierarchicalBitmap<Config::num_ticks> ask_bitmap_{};
    FlatOrderMap<Config::map_capacity> order_map_{};
    ObjectPool<OrderNode, Config::max_orders> pool_{};

    uint32_t best_bid_idx_ = kInvalidIndex;
    uint32_t best_ask_idx_ = kInvalidIndex;
    Quantity total_bid_volume_ = 0;
    Quantity total_ask_volume_ = 0;
    Timestamp sequence_ = 0;
    Listener* listener_ = nullptr;
};

} // namespace lob
