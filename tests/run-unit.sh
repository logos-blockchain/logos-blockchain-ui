#!/usr/bin/env bash
# Unit tests for the plain C++ helpers (no Qt). Builds into /extra/tmp, not the tree.
set -eu
cd "$(dirname "$0")/.."
out=${TMPDIR:-/tmp}/combine_plan_test
c++ -std=c++20 -Wall -Wextra -Werror -Isrc tests/combine_plan_test.cpp -o "$out"
"$out"
