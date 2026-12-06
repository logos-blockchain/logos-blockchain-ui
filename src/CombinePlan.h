#pragma once
// Planning for Combine (merging an account's largest notes so one transfer can carry more).
// Plain C++ with no Qt, so it is unit-tested on its own (tests/combine_plan_test.cpp).
//
// One transfer spends at most `maxInputs` notes (MAX_ZK_SIGNING_KEYS = 32), so the most one
// transfer can carry is the sum of the 32 largest notes, less a margin kept for the fee. A
// combine round sends that much from the account to itself: the 32 largest notes become one.
// The 31 places it frees fill with the next-largest notes, so with many small notes each
// round adds little. These functions simulate the rounds on the actual note list instead of
// extrapolating from one.

#include <algorithm>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace combine_plan {

// What one transfer can carry now (index 0) and after each further combine round (index k),
// simulated on `notes`. Ends once every note fits in one transfer (no more rounds help), or
// after `maxRounds`. Never empty.
inline std::vector<std::uint64_t> limitsByRound(std::vector<std::uint64_t> notes,
                                                std::uint64_t feeMargin, int maxInputs = 32,
                                                int maxRounds = 200)
{
    std::sort(notes.begin(), notes.end(), std::greater<std::uint64_t>());
    std::vector<std::uint64_t> limits;
    for (int round = 0;; ++round) {
        const std::size_t take = std::min<std::size_t>(notes.size(), std::size_t(maxInputs));
        std::uint64_t top = 0;
        for (std::size_t i = 0; i < take; ++i)
            top += notes[i];
        const std::uint64_t limit = top > feeMargin ? top - feeMargin : 0;
        limits.push_back(limit);
        if (notes.size() <= std::size_t(maxInputs) || round >= maxRounds)
            break;
        // The round's transfer: the `take` largest notes in, one note of `limit` out. The
        // change left from the fee margin is a few hundred thousand base units at most and
        // is left out, so the count can only err towards one round too many, never too few.
        notes.erase(notes.begin(), notes.begin() + std::ptrdiff_t(take));
        notes.insert(std::upper_bound(notes.begin(), notes.end(), limit, std::greater<std::uint64_t>()),
                     limit);
    }
    return limits;
}

// Rounds needed before one transfer can carry `amount`: 0 if it already can, -1 if it can't
// even after every note is merged.
inline int roundsToFit(const std::vector<std::uint64_t>& limits, std::uint64_t amount)
{
    for (std::size_t k = 0; k < limits.size(); ++k)
        if (limits[k] >= amount)
            return int(k);
    return -1;
}

// "Combine until it fits": what to do when a round has ended.
struct Decision {
    bool next = false;   // start another round
    std::string outcome; // when not: fits | cancelled | error | timeout | cantfit
};

inline Decision afterRound(const std::string& roundResult, bool cancelRequested,
                           std::uint64_t limitNow, std::uint64_t target, int roundsLeft)
{
    if (roundResult != "combined")
        return {false, roundResult == "timeout" ? "timeout" : "error"}; // stop, never carry on blind
    if (limitNow >= target)
        return {false, "fits"};
    if (roundsLeft < 0)
        return {false, "cantfit"};
    if (cancelRequested)
        return {false, "cancelled"};
    return {true, {}};
}

} // namespace combine_plan
