#pragma once

#include "types.hpp"

#include <array>
#include <concepts>
#include <cstddef>

namespace lob {

template <typename T>
concept EventListener = requires(T& listener,
                                 const TradeEvent& trade,
                                 const BookUpdateEvent& update) {
    { listener.on_trade(trade) } noexcept;
    { listener.on_book_update(update) } noexcept;
};

// Default zero-overhead listener; completely elided by the compiler.
struct NullEventListener {
    void on_trade(const TradeEvent&) noexcept {}
    void on_book_update(const BookUpdateEvent&) noexcept {}
};

// Fixed-capacity, zero-allocation event recorder for deterministic unit tests
// and differential fuzzing.
template <std::size_t MaxTrades = 4096, std::size_t MaxUpdates = 8192>
struct RecordingEventListener {
    std::array<TradeEvent, MaxTrades>      trades{};
    std::array<BookUpdateEvent, MaxUpdates> updates{};
    std::size_t trade_count  = 0;
    std::size_t update_count = 0;
    std::size_t dropped_trades  = 0;
    std::size_t dropped_updates = 0;

    void clear() noexcept {
        trade_count = 0;
        update_count = 0;
        dropped_trades = 0;
        dropped_updates = 0;
    }

    void on_trade(const TradeEvent& event) noexcept {
        if (trade_count < MaxTrades) {
            trades[trade_count++] = event;
        } else {
            ++dropped_trades;
        }
    }

    void on_book_update(const BookUpdateEvent& event) noexcept {
        if (update_count < MaxUpdates) {
            updates[update_count++] = event;
        } else {
            ++dropped_updates;
        }
    }
};

static_assert(EventListener<NullEventListener>);
static_assert(EventListener<RecordingEventListener<16, 16>>);

} // namespace lob
