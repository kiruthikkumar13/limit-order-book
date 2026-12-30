#pragma once

#include <cstdint>
#include <limits>
#include <optional>

namespace lob {

using PriceTick = int64_t;
using Quantity  = uint64_t;
using OrderId   = uint64_t;
using TraderId  = uint32_t;
using Timestamp = uint64_t;

inline constexpr uint32_t kInvalidIndex = std::numeric_limits<uint32_t>::max();
inline constexpr OrderId  kInvalidOrderId = std::numeric_limits<OrderId>::max();

enum class OrderSide : uint8_t {
    Buy  = 0,
    Sell = 1
};

enum class OrderType : uint8_t {
    Limit  = 0,
    Market = 1,
    IOC    = 2,
    FOK    = 3
};

enum class TimeInForce : uint8_t {
    GTC = 0, // Good-Til-Cancelled
    IOC = 1, // Immediate-or-Cancel
    FOK = 2  // Fill-or-Kill
};

enum class SelfTradePrevention : uint8_t {
    None             = 0,
    CancelResting    = 1,
    CancelAggressing = 2,
    CancelBoth       = 3
};

enum class OrderStatus : uint8_t {
    Accepted          = 0,
    Filled            = 1,
    PartiallyFilled   = 2,
    Cancelled         = 3,
    Modified          = 4,
    RejectedInvalid   = 5,
    RejectedDuplicate = 6,
    RejectedOutOfRange= 7,
    RejectedPoolFull  = 8,
    RejectedNotFound  = 9,
    RejectedFOK       = 10,
    RejectedSTP       = 11
};

enum class BookUpdateAction : uint8_t {
    Add    = 0,
    Modify = 1,
    Cancel = 2,
    Fill   = 3
};

struct OrderRequest {
    OrderId     order_id   = 0;
    TraderId    trader_id  = 0;
    PriceTick   price      = 0;
    Quantity    quantity   = 0;
    OrderSide   side       = OrderSide::Buy;
    OrderType   type       = OrderType::Limit;
    TimeInForce tif        = TimeInForce::GTC;
};

struct OrderResult {
    OrderStatus status          = OrderStatus::RejectedInvalid;
    Quantity    filled_quantity = 0;
    Quantity    leaves_quantity = 0;
    uint32_t    trades_executed = 0;
};

struct TradeEvent {
    OrderId   resting_order_id   = 0;
    OrderId   aggressing_order_id= 0;
    PriceTick price              = 0;
    Quantity  quantity           = 0;
    OrderSide aggressor_side     = OrderSide::Buy;
    Timestamp sequence           = 0;
};

struct BookUpdateEvent {
    OrderId          order_id         = 0;
    PriceTick        price            = 0;
    Quantity         new_level_volume = 0;
    OrderSide        side             = OrderSide::Buy;
    BookUpdateAction action           = BookUpdateAction::Add;
    Timestamp        sequence         = 0;
};

struct QueuePosition {
    Quantity    volume_ahead       = 0;
    std::size_t orders_ahead       = 0;
    Quantity    level_total_volume = 0;
    PriceTick   price              = 0;
    OrderSide   side               = OrderSide::Buy;
};

// Cache-line sized intrusive order node (strictly 64 bytes, zero false sharing).
struct alignas(64) OrderNode {
    OrderNode* prev        = nullptr; // 8 bytes
    OrderNode* next        = nullptr; // 8 bytes
    OrderId    order_id    = 0;       // 8 bytes
    PriceTick  price       = 0;       // 8 bytes
    Quantity   quantity    = 0;       // 8 bytes
    Timestamp  timestamp   = 0;       // 8 bytes
    uint32_t   pool_index  = 0;       // 4 bytes
    uint32_t   level_index = 0;       // 4 bytes
    TraderId   trader_id   = 0;       // 4 bytes
    OrderSide  side        = OrderSide::Buy; // 1 byte
    uint8_t    reserved[3] = {};      // 3 bytes
};

static_assert(sizeof(OrderNode) == 64, "OrderNode must fit in exactly one 64-byte cache line");
static_assert(alignof(OrderNode) == 64, "OrderNode must be 64-byte aligned");

// Intrusive FIFO doubly linked list representing one discrete price level.
struct alignas(32) PriceLevel {
    OrderNode* head         = nullptr; // 8 bytes
    OrderNode* tail         = nullptr; // 8 bytes
    Quantity   total_volume = 0;       // 8 bytes
    uint32_t   order_count  = 0;       // 4 bytes
    uint32_t   reserved     = 0;       // 4 bytes

    [[nodiscard]] bool empty() const noexcept { return head == nullptr; }

    void push_back(OrderNode* node) noexcept {
        node->prev = tail;
        node->next = nullptr;
        if (tail != nullptr) {
            tail->next = node;
        } else {
            head = node;
        }
        tail = node;
        total_volume += node->quantity;
        ++order_count;
    }

    void unlink(OrderNode* node) noexcept {
        if (node->prev != nullptr) {
            node->prev->next = node->next;
        } else {
            head = node->next;
        }
        if (node->next != nullptr) {
            node->next->prev = node->prev;
        } else {
            tail = node->prev;
        }
        node->prev = nullptr;
        node->next = nullptr;
        total_volume -= node->quantity;
        --order_count;
    }
};

static_assert(sizeof(PriceLevel) == 32, "PriceLevel must be 32 bytes (2 levels per cache line)");

[[nodiscard]] constexpr OrderSide opposite_side(OrderSide side) noexcept {
    return side == OrderSide::Buy ? OrderSide::Sell : OrderSide::Buy;
}

} // namespace lob
