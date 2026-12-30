#pragma once

#include "types.hpp"

#include <array>
#include <bit>
#include <cstddef>
#include <cstdint>

namespace lob {

// Three-level hierarchical 64-bit bitmap for constant-time best bid / best ask discovery
// and O(depth) non-empty tick iteration using hardware lzcnt/tzcnt instructions.
//
// Default 65,536 ticks:
//   L2 (leaf):    1,024 uint64_t words (8,192 bytes) - 1 bit per price tick
//   L1 (summary):    16 uint64_t words (  128 bytes) - 1 bit per L2 word
//   L0 (root):        1 uint64_t word  (    8 bytes) - 1 bit per L1 word
// Total footprint per side: ~8.3 KB (resides permanently in L1 data cache).
template <std::size_t NumTicks = 65536>
class HierarchicalBitmap {
    static_assert(NumTicks >= 4096 && NumTicks <= 262144 && (NumTicks % 4096 == 0),
                  "NumTicks must be a multiple of 4096 in [4096, 262144]");

    static constexpr std::size_t kL2Words = NumTicks / 64;
    static constexpr std::size_t kL1Words = kL2Words / 64;

    static_assert(kL1Words >= 1 && kL1Words <= 64, "L0 root word covers up to 64 L1 words");

public:
    HierarchicalBitmap() noexcept = default;

    void clear() noexcept {
        l2_.fill(0);
        l1_.fill(0);
        l0_ = 0;
    }

    void set(uint32_t tick_idx) noexcept {
        const uint32_t l2_idx = tick_idx >> 6;
        const uint64_t l2_bit = 1ULL << (tick_idx & 63U);
        l2_[l2_idx] |= l2_bit;

        const uint32_t l1_idx = l2_idx >> 6;
        const uint64_t l1_bit = 1ULL << (l2_idx & 63U);
        l1_[l1_idx] |= l1_bit;

        l0_ |= (1ULL << l1_idx);
    }

    void reset(uint32_t tick_idx) noexcept {
        const uint32_t l2_idx = tick_idx >> 6;
        const uint64_t l2_bit = 1ULL << (tick_idx & 63U);
        const uint64_t new_l2 = (l2_[l2_idx] &= ~l2_bit);
        if (new_l2 == 0) {
            const uint32_t l1_idx = l2_idx >> 6;
            const uint64_t l1_bit = 1ULL << (l2_idx & 63U);
            const uint64_t new_l1 = (l1_[l1_idx] &= ~l1_bit);
            if (new_l1 == 0) {
                l0_ &= ~(1ULL << l1_idx);
            }
        }
    }

    [[nodiscard]] bool test(uint32_t tick_idx) const noexcept {
        return (l2_[tick_idx >> 6] & (1ULL << (tick_idx & 63U))) != 0;
    }

    [[nodiscard]] bool empty() const noexcept {
        return l0_ == 0;
    }

    // Strict O(1) highest set bit (used for best_bid discovery).
    [[nodiscard]] uint32_t highest_set() const noexcept {
        if (l0_ == 0) [[unlikely]] {
            return kInvalidIndex;
        }
        const uint32_t l1_idx = 63U - static_cast<uint32_t>(std::countl_zero(l0_));
        const uint32_t l2_sub = 63U - static_cast<uint32_t>(std::countl_zero(l1_[l1_idx]));
        const uint32_t l2_idx = (l1_idx << 6) | l2_sub;
        const uint32_t bit    = 63U - static_cast<uint32_t>(std::countl_zero(l2_[l2_idx]));
        return (l2_idx << 6) | bit;
    }

    // Strict O(1) lowest set bit (used for best_ask discovery).
    [[nodiscard]] uint32_t lowest_set() const noexcept {
        if (l0_ == 0) [[unlikely]] {
            return kInvalidIndex;
        }
        const uint32_t l1_idx = static_cast<uint32_t>(std::countr_zero(l0_));
        const uint32_t l2_sub = static_cast<uint32_t>(std::countr_zero(l1_[l1_idx]));
        const uint32_t l2_idx = (l1_idx << 6) | l2_sub;
        const uint32_t bit    = static_cast<uint32_t>(std::countr_zero(l2_[l2_idx]));
        return (l2_idx << 6) | bit;
    }

    // Finds the highest set bit strictly below tick_idx (constant-time via hardware intrinsics).
    [[nodiscard]] uint32_t prev_set(uint32_t tick_idx) const noexcept {
        if (tick_idx == 0 || l0_ == 0) {
            return kInvalidIndex;
        }
        uint32_t idx = tick_idx - 1;
        uint32_t l2_idx = idx >> 6;
        uint32_t bit    = idx & 63U;

        // Mask out bits strictly above `bit` within the current L2 word.
        const uint64_t l2_mask = (bit == 63U) ? ~0ULL : ((1ULL << (bit + 1U)) - 1ULL);
        uint64_t word = l2_[l2_idx] & l2_mask;
        if (word != 0) {
            return (l2_idx << 6) | (63U - static_cast<uint32_t>(std::countl_zero(word)));
        }

        // Check remaining lower L2 words inside the same L1 summary word.
        uint32_t l1_idx = l2_idx >> 6;
        uint32_t l2_sub = l2_idx & 63U;
        if (l2_sub > 0) {
            const uint64_t l1_mask = (1ULL << l2_sub) - 1ULL;
            const uint64_t s1 = l1_[l1_idx] & l1_mask;
            if (s1 != 0) {
                const uint32_t prev_sub = 63U - static_cast<uint32_t>(std::countl_zero(s1));
                const uint32_t prev_l2  = (l1_idx << 6) | prev_sub;
                return (prev_l2 << 6) | (63U - static_cast<uint32_t>(std::countl_zero(l2_[prev_l2])));
            }
        }

        // Check lower L1 summary words via the L0 root word.
        if (l1_idx > 0) {
            const uint64_t l0_mask = (1ULL << l1_idx) - 1ULL;
            const uint64_t s0 = l0_ & l0_mask;
            if (s0 != 0) {
                const uint32_t prev_l1  = 63U - static_cast<uint32_t>(std::countl_zero(s0));
                const uint32_t prev_sub = 63U - static_cast<uint32_t>(std::countl_zero(l1_[prev_l1]));
                const uint32_t prev_l2  = (prev_l1 << 6) | prev_sub;
                return (prev_l2 << 6) | (63U - static_cast<uint32_t>(std::countl_zero(l2_[prev_l2])));
            }
        }

        return kInvalidIndex;
    }

    // Finds the lowest set bit strictly above tick_idx (constant-time via hardware intrinsics).
    [[nodiscard]] uint32_t next_set(uint32_t tick_idx) const noexcept {
        if (tick_idx + 1 >= NumTicks || l0_ == 0) {
            return kInvalidIndex;
        }
        uint32_t idx = tick_idx + 1;
        uint32_t l2_idx = idx >> 6;
        uint32_t bit    = idx & 63U;

        const uint64_t l2_mask = ~0ULL << bit;
        uint64_t word = l2_[l2_idx] & l2_mask;
        if (word != 0) {
            return (l2_idx << 6) | static_cast<uint32_t>(std::countr_zero(word));
        }

        uint32_t l1_idx = l2_idx >> 6;
        uint32_t l2_sub = l2_idx & 63U;
        if (l2_sub < 63U) {
            const uint64_t l1_mask = ~0ULL << (l2_sub + 1U);
            const uint64_t s1 = l1_[l1_idx] & l1_mask;
            if (s1 != 0) {
                const uint32_t next_sub = static_cast<uint32_t>(std::countr_zero(s1));
                const uint32_t next_l2  = (l1_idx << 6) | next_sub;
                return (next_l2 << 6) | static_cast<uint32_t>(std::countr_zero(l2_[next_l2]));
            }
        }

        if (l1_idx + 1U < kL1Words) {
            const uint64_t l0_mask = ~0ULL << (l1_idx + 1U);
            const uint64_t s0 = l0_ & l0_mask;
            if (s0 != 0) {
                const uint32_t next_l1  = static_cast<uint32_t>(std::countr_zero(s0));
                const uint32_t next_sub = static_cast<uint32_t>(std::countr_zero(l1_[next_l1]));
                const uint32_t next_l2  = (next_l1 << 6) | next_sub;
                return (next_l2 << 6) | static_cast<uint32_t>(std::countr_zero(l2_[next_l2]));
            }
        }

        return kInvalidIndex;
    }

    [[nodiscard]] static constexpr std::size_t num_ticks() noexcept { return NumTicks; }

private:
    alignas(64) std::array<uint64_t, kL2Words> l2_{};
    alignas(64) std::array<uint64_t, kL1Words> l1_{};
    uint64_t l0_ = 0;
};

} // namespace lob
