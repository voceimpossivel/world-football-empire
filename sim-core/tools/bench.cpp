#include <algorithm>
#include <chrono>
#include <iostream>

#include "wfe/match.hpp"
#include "squad.hpp"

int main() {
  using clk = std::chrono::steady_clock;
  wfe::Match m({}, {squad(1, 0.6), squad(2, 0.6)});
  std::vector<double> us;
  us.reserve(static_cast<std::size_t>(m.totalTicks()));
  std::size_t bytes = 0;
  const auto start = clk::now();
  while (!m.finished()) {
    const auto a = clk::now();
    m.step();
    if (m.tick() % wfe::kSnapshotPeriod == 0) bytes += m.snapshot().size();
    us.push_back(std::chrono::duration<double, std::micro>(clk::now() - a).count());
  }
  const double total = std::chrono::duration<double>(clk::now() - start).count();
  std::sort(us.begin(), us.end());
  std::cout << "ticks=" << us.size() << " total_s=" << total << " p50_us=" << us[us.size() / 2]
            << " p99_us=" << us[us.size() * 99 / 100] << " max_us=" << us.back() << " snapshot_bytes=" << m.snapshot().size()
            << " stream_kB_per_s=" << static_cast<double>(bytes) / 5400.0 / 1000.0 << " placar=" << m.score(0) << "x" << m.score(1) << " hash=" << std::hex << m.hash() << "\n";
}
