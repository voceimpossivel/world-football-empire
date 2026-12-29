#pragma once
// Núcleo de partida da etapa 01. NÃO é futebol ainda: não há passe, chute, gol
// nem IA. Prova o relógio, a ordem dos comandos, a reprodução e o custo por tick.
#include <array>
#include <cstdint>
#include <string>
#include <vector>

#include "wfe/ball.hpp"
#include "wfe/determinism.hpp"

namespace wfe {

inline constexpr int kTickHz = 50;
inline constexpr double kDt = 1.0 / kTickHz;
inline constexpr int kDecisionPeriod = 5;  // pontos seguros: a cada 100 ms
inline constexpr int kSnapshotPeriod = 2;  // 25 snapshots por segundo
inline constexpr int kTrackPeriod = 500;   // trilha de hashes: um ponto a cada 10 s
inline constexpr int kOnPitch = 11;

enum class Formation : int { F442 = 0, F433 = 1, F352 = 2 };
enum class CommandType : int { SetFormation = 0, SetLine = 1, SetWidth = 2, SetIntensity = 3, Substitute = 4 };

struct Command {
  std::int64_t receivedTick{0};  // atribuído pelo servidor, nunca pelo cliente
  int team{0};
  std::uint32_t seq{0};          // por equipe, atribuído pelo servidor
  CommandType type{CommandType::SetFormation};
  int a{0};
  int b{0};
};

struct PlayerSpec {
  double maxSpeed{8.0};  // m/s
  double accel{4.0};     // m/s^2
  double stamina{1.0};   // 0..1
};

struct TeamSheet {
  std::vector<PlayerSpec> roster;  // 0..10 titulares, 11.. reservas
};

struct MatchConfig {
  std::uint64_t seed{1};
  double pitchLength{105}, pitchWidth{68};
  int halfSeconds{45 * 60};
  int maxSubs{5};
  Surface surface{kDryGrass};
  // Bancada: lança a bola do centro a cada 10 s para exercitar a física.
  bool ballMachine{true};
};

struct Tactics {
  Formation formation{Formation::F442};
  int line{50}, width{50}, intensity{50};  // 0..100
};

struct Runner {
  Vec3 pos, vel;
  double energy{1.0};
  int roster{0};
};

struct Event {
  std::int64_t tick;
  std::string type;
  int team;
  std::uint32_t seq;
  std::string detail;
};

// Um valor do estado canônico: nome legível e os 64 bits exatos.
struct StateField {
  std::string name;
  std::uint64_t bits;
  bool real;  // true: bits de um double; false: inteiro
};

class Match {
 public:
  Match(MatchConfig cfg, std::array<TeamSheet, 2> sheets);

  // Retoma de um checkpoint feito com a mesma configuração e os mesmos elencos. Lança
  // std::invalid_argument se estiver corrompido, for de outra partida ou de outra versão.
  // Quem chama reenvia do registro todo comando com receivedTick >= tick() - kDecisionPeriod;
  // os anteriores já estão no estado. events() e track() recomeçam vazios.
  static Match restore(MatchConfig cfg, std::array<TeamSheet, 2> sheets, const std::vector<std::uint8_t>& checkpoint);
  // Estado completo e verificável. Só em ponto seguro (tick múltiplo de kDecisionPeriod).
  std::vector<std::uint8_t> checkpoint() const;

  // Aceita um comando já autenticado. false se repetido, atrasado ou equipe inválida.
  bool submit(const Command& c);
  void step();
  void run() { while (!finished()) step(); }

  bool finished() const { return tick_ >= totalTicks(); }
  std::int64_t tick() const { return tick_; }
  std::int64_t totalTicks() const { return 2LL * cfg_.halfSeconds * kTickHz; }
  // Hash encadeado: configuração, eventos e estado de todos os pontos seguros até aqui.
  std::uint64_t hash() const { return hash_; }
  // Hash encadeado nos ticks 0, kTrackPeriod, 2*kTrackPeriod... Localiza a janela da divergência.
  const std::vector<std::uint64_t>& track() const { return track_; }
  const Ball& ball() const { return ball_; }
  const Runner& player(int team, int i) const { return field_[team][i]; }
  const Tactics& tactics(int team) const { return tactics_[team]; }
  const std::vector<Event>& events() const { return events_; }
  std::vector<std::uint8_t> snapshot() const;  // para clientes: arredondado e parcial

  // Estado esportivo exato, sempre na mesma ordem. Comandos já recebidos e ainda não aplicados
  // ficam de fora: quando chegaram não altera a partida, e eles estão no registro de comandos.
  std::vector<StateField> state() const;
  std::vector<StateField> setup() const;               // configuração e elencos, fixos na partida
  std::vector<std::uint8_t> canonicalState() const;    // state() com 8 bytes little-endian por valor

 private:
  void applyDue();
  std::string apply(const Command& c);  // vazio quando aceito, senão o motivo
  Vec3 anchor(int team, int slot) const;
  void movePlayers();
  void sealSafePoint();
  // Única lista do que é estado: hash, bytes e inspeção percorrem esta mesma função.
  template <class Self, class V> static void visitState(Self& self, V&& v);
  template <class V> void visitSetup(V&& v) const;

  MatchConfig cfg_;
  std::array<TeamSheet, 2> sheets_;
  std::array<std::array<Runner, kOnPitch>, 2> field_{};
  std::array<Tactics, 2> tactics_{};
  std::array<std::vector<bool>, 2> used_{};
  std::array<int, 2> subs_{0, 0};
  std::array<std::vector<std::uint32_t>, 2> seen_{};
  std::vector<Command> queue_;
  std::vector<Event> events_;
  Ball ball_{};
  Rng rng_;
  std::int64_t tick_{0};
  std::int64_t acceptFrom_{0};  // menor receivedTick que ainda pode ser aplicado na hora certa
  std::uint64_t setupHash_{0};
  std::uint64_t hash_{0};
  std::size_t sealedEvents_{0};
  std::vector<std::uint64_t> track_;
};

}  // namespace wfe
