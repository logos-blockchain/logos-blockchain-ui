// Unit tests for src/CombinePlan.h. Run: tests/run-unit.sh
#include "CombinePlan.h"

#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

using namespace combine_plan;

static int failures = 0;
#define CHECK(cond)                                                              \
    do {                                                                         \
        if (!(cond)) {                                                           \
            std::fprintf(stderr, "FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); \
            ++failures;                                                          \
        }                                                                        \
    } while (0)

int main()
{
    const std::uint64_t fee = 1000000;

    // Few notes: everything already fits; no rounds.
    {
        const std::vector<std::uint64_t> notes{500000000, 300000000};
        const auto limits = limitsByRound(notes, fee);
        CHECK(limits.size() == 1);
        CHECK(limits[0] == 800000000 - fee);
        CHECK(roundsToFit(limits, 700000000) == 0);
        CHECK(roundsToFit(limits, 900000000) == -1); // more than the whole balance: can't fit
    }

    // 100 equal notes of 1000: limit grows by the next notes each round, exact count.
    {
        const std::vector<std::uint64_t> notes(100, 1000);
        const auto limits = limitsByRound(notes, 0);
        // round 0: 32 notes = 32000. After round 1: one 32000 + 31 x 1000 = 63000, 69 notes left.
        CHECK(limits[0] == 32000);
        CHECK(limits[1] == 63000);
        CHECK(limits[2] == 94000);
        // Round 3 leaves 7 notes (one 94000 + 6 x 1000): all fit, 100000 in one transfer.
        CHECK(limits.back() == 100000);
        CHECK(limits.size() == 4);
        CHECK(roundsToFit(limits, 32000) == 0);
        CHECK(roundsToFit(limits, 60000) == 1);
        CHECK(roundsToFit(limits, 95000) == 3);
        CHECK(roundsToFit(limits, 100001) == -1); // can't fit even with every note merged
    }

    // The fee margin comes off each round's limit and the merged note carries it forward.
    {
        const std::vector<std::uint64_t> notes(64, 1000);
        const auto limits = limitsByRound(notes, 100);
        CHECK(limits[0] == 32000 - 100);
        CHECK(limits[1] == (31900 + 31 * 1000) - 100);
    }

    // Unsorted input gives the same plan as sorted.
    {
        std::vector<std::uint64_t> a{5, 900, 3, 40000, 7, 12};
        std::vector<std::uint64_t> b{40000, 900, 12, 7, 5, 3};
        CHECK(limitsByRound(a, 0, 2) == limitsByRound(b, 0, 2));
    }

    // The loop: a round error or timeout stops it, whatever else holds.
    CHECK(!afterRound("error", false, 0, 10, 3).next);
    CHECK(afterRound("error", false, 0, 10, 3).outcome == "error");
    CHECK(afterRound("timeout", false, 0, 10, 3).outcome == "timeout");
    // Fits: stops with fits, even if cancel was asked meanwhile.
    CHECK(afterRound("combined", true, 10, 10, 0).outcome == "fits");
    // Cancel between rounds stops it.
    CHECK(!afterRound("combined", true, 5, 10, 2).next);
    CHECK(afterRound("combined", true, 5, 10, 2).outcome == "cancelled");
    // Can't fit any more: stops and says so.
    CHECK(afterRound("combined", false, 5, 10, -1).outcome == "cantfit");
    // Otherwise it carries on.
    CHECK(afterRound("combined", false, 5, 10, 2).next);

    if (failures) {
        std::fprintf(stderr, "%d failure(s)\n", failures);
        return EXIT_FAILURE;
    }
    std::puts("combine_plan: all tests passed");
    return EXIT_SUCCESS;
}
