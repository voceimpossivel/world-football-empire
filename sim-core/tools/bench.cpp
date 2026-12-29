#include <algorithm>
#include <chrono>
#include <iostream>

#include "wfe/match.hpp"

int main() {
  using clk = std::chrono::steady_clock;
  wfe::TeamSheet t;
  t.roster.assign(18, {});
  wfe::Match m({}, {t, t});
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
            << " stream_kB_per_s=" << static_cast<double>(bytes) / 5400.0 / 1000.0 << " hash=" << std::hex << m.hash() << "\n";
}
