cmake_minimum_required(VERSION 3.20)
project(lob_engine LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Strict warning hygiene & Release tuning
if (CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    add_compile_options(-Wall -Wextra -Werror -Wpedantic -Wshadow -Wconversion)
endif()

add_library(lob INTERFACE)
target_include_directories(lob INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/include)

if (CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    set(LOB_OPT_FLAGS -O3 -march=native -DNDEBUG)
endif()

enable_testing()

# 1. Deterministic unit tests
add_executable(test_lob tests/test_lob.cpp)
target_link_libraries(test_lob PRIVATE lob)
target_compile_options(test_lob PRIVATE ${LOB_OPT_FLAGS})
add_test(NAME test_lob COMMAND test_lob)

# 2. Randomized differential fuzz tester (500,000+ operations vs NaiveReferenceBook)
add_executable(fuzz_differential tests/fuzz_differential.cpp)
target_link_libraries(fuzz_differential PRIVATE lob)
target_compile_options(fuzz_differential PRIVATE ${LOB_OPT_FLAGS})
add_test(NAME fuzz_differential COMMAND fuzz_differential)

# 3. Nanosecond micro-benchmark harness
add_executable(bench_lob benchmarks/bench_lob.cpp)
target_link_libraries(bench_lob PRIVATE lob)
target_compile_options(bench_lob PRIVATE ${LOB_OPT_FLAGS})
