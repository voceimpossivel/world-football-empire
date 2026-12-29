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
set(WFE_SIM_SOURCES src/ball.cpp src/determinism.cpp src/match.cpp src/contact.cpp src/decide.cpp src/move.cpp src/rules.cpp)
add_library(wfe_sim ${WFE_SIM_SOURCES})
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

add_executable(wfe_lab tools/lab.cpp)
find_package(Threads REQUIRED)
target_link_libraries(wfe_lab PRIVATE wfe_sim Threads::Threads)

add_executable(wfe_audit tools/audit.cpp)
target_link_libraries(wfe_audit PRIVATE wfe_sim Threads::Threads)

add_executable(wfe_view tools/view.cpp)
target_link_libraries(wfe_view PRIVATE wfe_sim)

enable_testing()
add_executable(wfe_tests tests/tests.cpp tests/football.cpp)
target_link_libraries(wfe_tests PRIVATE wfe_sim Threads::Threads)
target_compile_definitions(wfe_tests PRIVATE WFE_REFERENCE_FILE="${CMAKE_CURRENT_SOURCE_DIR}/tests/reference.txt")
add_test(NAME wfe_tests COMMAND wfe_tests)

# Motor propositalmente divergente em 1 ulp no tick 1234, para provar que a busca o encontra.
add_executable(wfe_match_runner_drift EXCLUDE_FROM_ALL tools/match_runner.cpp ${WFE_SIM_SOURCES})
target_include_directories(wfe_match_runner_drift PRIVATE include)
target_compile_options(wfe_match_runner_drift PRIVATE $<TARGET_PROPERTY:wfe_sim,INTERFACE_COMPILE_OPTIONS>)
target_compile_definitions(wfe_match_runner_drift PRIVATE WFE_TEST_DRIFT_TICK=1234)
