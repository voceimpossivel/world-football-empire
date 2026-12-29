cmake_minimum_required(VERSION 3.22)
project(wfe_sim_core CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

# Biblioteca sem dependência de Unreal, SO ou relógio real. O plugin Unreal,
# o servidor de partidas e as ferramentas compilam exatamente estes arquivos.
add_library(wfe_sim src/ball.cpp src/match.cpp)
target_include_directories(wfe_sim PUBLIC include)
# Determinismo: proíbe fusão de multiplicação-soma e reordenação de ponto flutuante.
if(MSVC)
  target_compile_options(wfe_sim PUBLIC /fp:strict /W4)
else()
  target_compile_options(wfe_sim PUBLIC -ffp-contract=off -fno-fast-math -Wall -Wextra -Wpedantic -Werror)
endif()

add_executable(wfe_match_runner tools/match_runner.cpp)
target_link_libraries(wfe_match_runner PRIVATE wfe_sim)
add_executable(wfe_bench tools/bench.cpp)
target_link_libraries(wfe_bench PRIVATE wfe_sim)

enable_testing()
add_executable(wfe_tests tests/tests.cpp)
target_link_libraries(wfe_tests PRIVATE wfe_sim)
add_test(NAME wfe_tests COMMAND wfe_tests)
