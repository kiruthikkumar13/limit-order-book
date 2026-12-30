#pragma once

#include "types.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <limits>
#include <new>
#include <type_traits>
#include <utility>

namespace lob {

// Fixed-capacity, cache-aligned object pool with an intrusive free-list index stack
// and lazy bump allocation so cold initialization never faults untouched pages.
// Guarantees zero heap allocations during allocate() and deallocate().
template <typename T, std::size_t Capacity>
class ObjectPool {
    static_assert(Capacity > 0, "ObjectPool Capacity must be > 0");
    static_assert(Capacity < std::numeric_limits<uint32_t>::max(),
                  "ObjectPool Capacity must fit in uint32_t");
    static_assert(sizeof(T) >= sizeof(uint32_t),
                  "ObjectPool element must be at least 4 bytes for intrusive free-list link");

private:
    static constexpr std::size_t kSlotAlign = alignof(T) > 64 ? alignof(T) : 64;

    struct alignas(kSlotAlign) Slot {
        union {
            uint32_t next_free;
            std::byte raw[sizeof(T)];
        };
    };

public:
    ObjectPool() noexcept = default;
    ObjectPool(const ObjectPool&) = delete;
    ObjectPool& operator=(const ObjectPool&) = delete;
    ObjectPool(ObjectPool&&) = delete;
    ObjectPool& operator=(ObjectPool&&) = delete;

    ~ObjectPool() noexcept {
        // Callers using trivially destructible types incur zero teardown cost.
        // Non-trivial types are expected to be deallocated prior to pool destruction.
    }

    template <typename... Args>
    [[nodiscard]] std::pair<T*, uint32_t> allocate(Args&&... args) noexcept {
        uint32_t idx = kInvalidIndex;
        if (free_head_ != kInvalidIndex) {
            idx = free_head_;
            free_head_ = slots_[idx].next_free;
        } else if (bump_cursor_ < Capacity) {
            idx = bump_cursor_++;
        } else {
            return {nullptr, kInvalidIndex};
        }

        T* ptr = ::new (static_cast<void*>(slots_[idx].raw)) T(std::forward<Args>(args)...);
        ++live_count_;
        return {ptr, idx};
    }

    void deallocate(uint32_t idx) noexcept {
        T* ptr = std::launder(reinterpret_cast<T*>(slots_[idx].raw));
        if constexpr (!std::is_trivially_destructible_v<T>) {
            ptr->~T();
        } else {
            (void)ptr;
        }
        slots_[idx].next_free = free_head_;
        free_head_ = idx;
        --live_count_;
    }

    void deallocate(T* ptr) noexcept {
        deallocate(index_of(ptr));
    }

    [[nodiscard]] T* get(uint32_t idx) noexcept {
        return std::launder(reinterpret_cast<T*>(slots_[idx].raw));
    }

    [[nodiscard]] const T* get(uint32_t idx) const noexcept {
        return std::launder(reinterpret_cast<const T*>(slots_[idx].raw));
    }

    [[nodiscard]] uint32_t index_of(const T* ptr) const noexcept {
        const auto* slot_ptr = reinterpret_cast<const Slot*>(ptr);
        return static_cast<uint32_t>(slot_ptr - slots_.data());
    }

    void reset() noexcept {
        free_head_ = kInvalidIndex;
        bump_cursor_ = 0;
        live_count_ = 0;
    }

    [[nodiscard]] std::size_t size() const noexcept { return live_count_; }
    [[nodiscard]] static constexpr std::size_t capacity() noexcept { return Capacity; }
    [[nodiscard]] bool full() const noexcept { return live_count_ == Capacity; }
    [[nodiscard]] bool empty() const noexcept { return live_count_ == 0; }
    [[nodiscard]] std::size_t high_water_mark() const noexcept { return bump_cursor_; }

private:
    alignas(64) std::array<Slot, Capacity> slots_{};
    uint32_t free_head_   = kInvalidIndex;
    uint32_t bump_cursor_ = 0;
    uint32_t live_count_  = 0;
};

} // namespace lob
