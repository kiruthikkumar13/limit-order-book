#pragma once

#include "types.hpp"

#include <array>
#include <bit>
#include <cstddef>
#include <cstdint>

namespace lob {

// Pre-allocated, open-addressed flat hash map mapping OrderId -> uint32_t pool index.
// Uses Fibonacci multiplicative hashing, linear probing, and tombstone-free
// backward-shift deletion so lookup/cancel latency stays strictly O(1) even under
// high churn (85%+ cancel-to-trade ratio).
template <std::size_t CapacityPow2>
class FlatOrderMap {
    static_assert(CapacityPow2 >= 16 && std::has_single_bit(CapacityPow2),
                  "FlatOrderMap CapacityPow2 must be a power of 2 >= 16");

    static constexpr std::size_t kMask = CapacityPow2 - 1;
    static constexpr uint64_t    kFibMultiplier = 11400714819323198485ULL;
    static constexpr unsigned    kShift = 64U - static_cast<unsigned>(std::countr_zero(CapacityPow2));

    struct Entry {
        OrderId  key   = kInvalidOrderId;
        uint32_t value = kInvalidIndex;
        uint32_t pad   = 0;
    };

    static_assert(sizeof(Entry) == 16, "FlatOrderMap::Entry should be 16 bytes (4 per cache line)");

public:
    FlatOrderMap() noexcept {
        clear();
    }

    FlatOrderMap(const FlatOrderMap&) = delete;
    FlatOrderMap& operator=(const FlatOrderMap&) = delete;

    void clear() noexcept {
        for (auto& e : entries_) {
            e.key = kInvalidOrderId;
            e.value = kInvalidIndex;
        }
        size_ = 0;
    }

    [[nodiscard]] bool insert(OrderId key, uint32_t value) noexcept {
        if (key == kInvalidOrderId || size_ >= max_load()) [[unlikely]] {
            return false;
        }
        std::size_t idx = hash_index(key);
        while (true) {
            Entry& e = entries_[idx];
            if (e.key == kInvalidOrderId) {
                e.key = key;
                e.value = value;
                ++size_;
                return true;
            }
            if (e.key == key) [[unlikely]] {
                return false; // Duplicate OrderId
            }
            idx = (idx + 1) & kMask;
        }
    }

    [[nodiscard]] uint32_t find(OrderId key) const noexcept {
        if (key == kInvalidOrderId) [[unlikely]] {
            return kInvalidIndex;
        }
        std::size_t idx = hash_index(key);
        while (true) {
            const Entry& e = entries_[idx];
            if (e.key == key) {
                return e.value;
            }
            if (e.key == kInvalidOrderId) {
                return kInvalidIndex;
            }
            idx = (idx + 1) & kMask;
        }
    }

    // Erases key and closes probe cluster via backward-shift deletion (no tombstones).
    bool erase(OrderId key) noexcept {
        if (key == kInvalidOrderId) [[unlikely]] {
            return false;
        }
        std::size_t i = hash_index(key);
        while (true) {
            const Entry& e = entries_[i];
            if (e.key == kInvalidOrderId) {
                return false;
            }
            if (e.key == key) {
                break;
            }
            i = (i + 1) & kMask;
        }

        // Backward-shift subsequent entries belonging to the same or earlier probe chains.
        std::size_t j = (i + 1) & kMask;
        while (entries_[j].key != kInvalidOrderId) {
            const std::size_t home = hash_index(entries_[j].key);
            if (((j - home) & kMask) >= ((j - i) & kMask)) {
                entries_[i] = entries_[j];
                i = j;
            }
            j = (j + 1) & kMask;
        }
        entries_[i].key = kInvalidOrderId;
        entries_[i].value = kInvalidIndex;
        --size_;
        return true;
    }

    [[nodiscard]] std::size_t size() const noexcept { return size_; }
    [[nodiscard]] static constexpr std::size_t capacity() noexcept { return CapacityPow2; }
    [[nodiscard]] static constexpr std::size_t max_load() noexcept { return CapacityPow2 / 2; }

private:
    [[nodiscard]] static constexpr std::size_t hash_index(OrderId key) noexcept {
        return static_cast<std::size_t>((key * kFibMultiplier) >> kShift);
    }

    alignas(64) std::array<Entry, CapacityPow2> entries_{};
    std::size_t size_ = 0;
};

} // namespace lob
