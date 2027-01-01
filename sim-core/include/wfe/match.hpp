#pragma once
// Núcleo de partida: 22 jogadores decidem, tocam a bola e o árbitro aplica as regras.
// O placar só muda quando a bola cruza a linha do gol; nada aqui sorteia resultado.
// match.cpp: ciclo de vida, comandos e estado. contact.cpp: jogador e bola. decide.cpp: quem
// está com a bola. move.cpp: quem está sem ela e o goleiro. rules.cpp: árbitro e reinícios.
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

// Medidas da regra 1.
inline constexpr double kGoalHalf = 3.66, kGoalHeight = 2.44, kPostRadius = 0.06;
inline constexpr double kBoxDepth = 16.5, kBoxHalf = 20.16, kSmallBoxDepth = 5.5;
inline constexpr double kPenaltySpot = 11.0, kFreeKickDistance = 9.15;
inline constexpr double kFoulReach = 0.86, kSerious = 1.75;  // carrinho que pega o homem, em metros; força que vale vermelho direto

enum class Formation : int { F442 = 0, F433 = 1, F352 = 2 };
// Ordem condicional: só vale se, na hora de aplicar, o jogo estiver assim para a equipe.
enum class When : int { Always = 0, Losing = 1, Drawing = 2, Winning = 3, LosingByTwo = 4, WinningByTwo = 5, FewerPlayers = 6, MorePlayers = 7, OutBooked = 8 };  // OutBooked: só numa troca, se quem sai (a) tem amarelo
enum class CommandType : int { SetFormation = 0, SetLine = 1, SetWidth = 2, SetIntensity = 3, Substitute = 4 };

struct Command {
  std::int64_t receivedTick{0};  // atribuído pelo servidor, nunca pelo cliente
  int team{0};
  std::uint32_t seq{0};          // por equipe, atribuído pelo servidor
  CommandType type{CommandType::SetFormation};
  int a{0};
  int b{0};
  When when{When::Always};
};

// Atributos técnicos de 0 a 1, com os mesmos nomes de players.attribute_history.
struct PlayerSpec {
  double maxSpeed{8.0};  // m/s
  double accel{4.0};     // m/s^2
  double stamina{1.0};
  double strength{0.6}, passing{0.6}, dribbling{0.6}, finishing{0.6}, tackling{0.6};
  double positioning{0.6}, goalkeeping{0.6}, composure{0.6};
  double height{1.80};   // m
  double foot{0};        // pé bom: -1 esquerdo, 1 direito, 0 os dois ou desconhecido
  double morale{0};      // -1 abatido .. 0 normal .. 1 confiante, como chega ao jogo
  double condition{1};   // 0 exausto .. 1 descansado: o fôlego com que entra em campo
};

struct TeamSheet {
  std::vector<PlayerSpec> roster;  // 0..10 titulares (0 é o goleiro), 11.. reservas
};

struct MatchConfig {
  std::uint64_t seed{1};
  double pitchLength{105}, pitchWidth{68};
  int halfSeconds{45 * 60};
  int maxSubs{5};
  Surface surface{kDryGrass};
  double crowd{0};  // 1: casa cheia do mandante; 0: campo neutro; -1: torcida toda do visitante
  bool var{false};  // árbitro de vídeo: o regulamento da competição decide
  // Mata-mata: o que fazer se, somado o jogo de ida, os 90 minutos acabam empatados.
  bool extraTime{false}, shootout{false};
  std::array<int, 2> aggregate{0, 0};  // gols do jogo de ida, na ordem das equipes deste jogo
};

struct Tactics {
  Formation formation{Formation::F442};
  int line{50}, width{50}, intensity{50};  // 0..100
};

struct Runner {
  Vec3 pos, vel;
  double energy{1.0};
  int roster{0};
  int nextRoster{-1};          // troca aceita, à espera de bola parada
  bool active{true};           // false depois de expulso
  int yellows{0};
  bool hurt{false};            // machucado: manca até a próxima parada e sai
  bool owed{false};            // amarelo a mostrar na próxima parada, por causa da vantagem
  // Intenção de movimento, refeita a cada 100 ms.
  Vec3 target{};
  double effort{0.5}, arrive{0};  // fração da velocidade máxima; velocidade ao chegar
  std::int64_t busyUntil{0};   // antes disso não toca de novo na bola
  std::int64_t downUntil{0};   // caído ou batido: não corre
  // No último toque do companheiro: o que o bandeirinha viu, a verdade e se foi por pouco.
  bool offside{false}, offsideReal{false}, offsideClose{false};
  double offsideX{0};          // onde ele estava naquele toque, no eixo do campo
};

enum class Phase : int { Play = 0, Restart = 1, KeeperHolds = 2, Review = 3, Over = 4 };  // Over: disputa de pênaltis decidida
enum class Restart : int { KickOff = 0, ThrowIn = 1, GoalKick = 2, Corner = 3, IndirectFreeKick = 4, DirectFreeKick = 5, Penalty = 6 };

// Lance do ataque em andamento que pode anular um gol. Acaba quando o rival joga a bola.
enum class DoubtKind : int { None = 0, Offside = 1, Foul = 2 };
struct Doubt {
  DoubtKind kind{DoubtKind::None};
  bool real{false};                 // falso: impedimento por pouco que não existiu
  bool raised{false};               // com VAR, o bandeirinha viu e esperou o fim do ataque
  int team{-1}, player{-1}, victim{-1};  // quem infringiu e, na falta, o elenco de quem sofreu
  std::int64_t tick{0};             // do passe, no impedimento; do contato, na falta
  Vec3 spot{};
  double x{0}, line{0};             // impedimento: atleta e linha no eixo do campo
};

// Revisão do VAR em andamento, já com a decisão final. O jogo só a aplica no fim do prazo.
enum class ReviewKind : int { None = 0, Goal = 1, Penalty = 2, RedCard = 3 };
struct Review {
  ReviewKind kind{ReviewKind::None};
  int team{-1}, player{-1}, victim{-1};  // autor do gol ou da falta e, na falta, a posição de quem sofreu
  std::int64_t tick{0};
  bool ownGoal{false}, changed{false};
  bool foul{false}, penalty{false};
  int card{0}, reason{0};           // como em Ruling
  Vec3 spot{};
};

struct Play {
  Phase phase{Phase::Restart};
  Restart restart{Restart::KickOff};
  int team{0}, taker{10};           // quem reinicia ou o goleiro com a bola nas mãos
  Vec3 spot{};
  std::int64_t readyTick{0};
  int possession{0};                // quem está mais perto de jogar a bola
  int lastTeam{-1}, lastPlayer{-1}; // último toque, inclusive desvio
  bool lastDeliberate{false};       // falso em desvio
  bool lastByFoot{false};           // para a regra do recuo ao goleiro
  std::int64_t lastTick{0};
  int barredTeam{-1}, barredPlayer{-1};   // quem reiniciou não toca duas vezes seguidas
  int passTeam{-1}, passPlayer{-1};       // passe em andamento
  int assistTeam{-1}, assistPlayer{-1}, assistTo{-1};
  int shotTeam{-1}, shotPlayer{-1};       // finalização em andamento
  int parryTeam{-1}, parryPlayer{-1};     // quem finalizou a bola que o goleiro só espalmou
  std::int64_t shotTick{0};
  double shotRead{0};               // erro de leitura do goleiro nesta finalização, em metros
  int firstKickOff{0};
  std::int64_t offsideTick{0};      // toque que valeu para o impedimento
  double offsideLine{0};            // a linha naquele toque, no eixo do campo
  Doubt doubt{};
  Review review{};
  int advantageTeam{-1};            // sofreu falta e segue com a bola; se a perder logo, o árbitro volta
  std::int64_t advantageUntil{0};
  Vec3 advantageSpot{};
};

struct PlayerStats {
  std::uint32_t passes{0}, completed{0}, shots{0}, onTarget{0}, goals{0}, assists{0};
  std::uint32_t tackles{0}, tacklesWon{0}, interceptions{0}, fouls{0}, saves{0}, touches{0};
  double distance{0};  // m
};

struct Event {
  std::int64_t tick;
  std::string type;
  int team;
  std::uint32_t seq;   // só para comandos; 0 nos fatos do jogo
  std::string detail;  // "player=7 x=1234 y=-560": elenco e centímetros
};

// Um valor do estado canônico: nome legível e os 64 bits exatos.
struct StateField {
  std::string name;
  std::uint64_t bits;
  bool real;  // true: bits de um double; false: inteiro
};

// Registro de uma decisão com a bola, para auditoria. Não é estado: não entra no hash, no
// checkpoint nem no sorteio, e observar não muda a partida. Posições em metros no campo.
struct Alternative {
  const char* kind;       // pass, loft, shot, carry, clear
  Vec3 target;
  int mate{-1};           // elenco de quem receberia
  double ok{0};           // chance que o jogador dá de funcionar; no chutão, sem estimativa
  double win{0}, lose{0}; // valor, em gols, se funcionar e se não
  double value{0};        // nota pelos critérios
  double noise{0};        // erro de avaliação somado à nota; decide a soma das duas
};
struct Decision {
  std::int64_t tick{0};
  int team{0}, player{0};      // elenco
  int restart{-1};             // Restart da bola parada, 7 com o goleiro segurando, -1 em jogo
  Vec3 ball;
  double pressure{0}, difficulty{0};
  std::vector<Alternative> options;
  std::vector<int> offside;    // companheiros descartados por parecerem impedidos
  int chosen{-1};              // índice em options; -1 se nada era possível
  const char* done{""};        // o que executou: pode dominar antes de conduzir
  // Próximo toque deliberado ou apito: teammate, self, rival, goal, conceded, restart_for, restart_against, end.
  // Vazio enquanto não aconteceu.
  const char* outcome{""};
  std::int64_t outcomeTick{-1};
  int outcomePlayer{-1};       // elenco de quem tocou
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
  // Duração pelo que se sabe agora. Cresce com os acréscimos, a prorrogação e os pênaltis; nunca diminui.
  std::int64_t totalTicks() const { return periodEnd_ + (period_ == 0 || period_ == 2 ? periodTicks() : 0); }
  // 0 e 1: tempos normais; 2 e 3: prorrogação; 4: disputa de pênaltis.
  int period() const { return period_; }
  int regularScore(int team) const { return period_ < 2 ? score_[team] : regular_[team]; }
  int shootoutGoals(int team) const { return shootoutGoals_[team]; }
  int shootoutKicks(int team) const { return shootoutKicks_[team]; }
  // Hash encadeado: configuração, eventos e estado de todos os pontos seguros até aqui.
  std::uint64_t hash() const { return hash_; }
  // Hash encadeado nos ticks 0, kTrackPeriod, 2*kTrackPeriod... Localiza a janela da divergência.
  const std::vector<std::uint64_t>& track() const { return track_; }
  const Ball& ball() const { return ball_; }
  const Play& play() const { return play_; }
  const Runner& player(int team, int i) const { return field_[team][i]; }
  const Tactics& tactics(int team) const { return tactics_[team]; }
  int score(int team) const { return score_[team]; }
  double mood(int team) const { return mood_[team]; }
  // O dia de cada atleta, por posição no elenco: 0 é o normal dele, na escala dos atributos.
  const std::vector<double>& day(int team) const { return day_[team]; }
  const std::vector<PlayerStats>& stats(int team) const { return stats_[team]; }  // por posição no elenco
  std::int64_t possessionTicks(int team) const { return possessionTicks_[team]; } // bola em jogo com a equipe
  const std::vector<Event>& events() const { return events_; }
  // Passa a anotar aqui cada decisão com a bola; nullptr desliga. O vetor deve viver mais que a partida.
  void watch(std::vector<Decision>* log) { watch_ = log; }
  std::vector<std::uint8_t> snapshot() const;  // para clientes: arredondado e parcial

  // Estado esportivo exato, sempre na mesma ordem. Comandos já recebidos e ainda não aplicados
  // ficam de fora: quando chegaram não altera a partida, e eles estão no registro de comandos.
  std::vector<StateField> state() const;
  std::vector<StateField> setup() const;               // configuração e elencos, fixos na partida
  std::vector<std::uint8_t> canonicalState() const;    // state() com 8 bytes little-endian por valor

 private:
  friend struct MatchTest;  // os testes montam lances exatos; o jogo não usa

  struct Id { int team{-1}, i{-1}; };
  struct Reach { double time{1e9}; Vec3 point{}, vel{}; };  // até onde e quando alguém alcança a bola
  struct Future { double t; Vec3 pos, vel; };
  struct Option;  // decide.cpp
  struct Look { double contact, severity; Vec3 at; };  // um lance como aconteceu, ou como alguém o viu
  struct Ruling { bool foul, penalty; int card, reason; };  // cartão: 0, 1 amarelo, 2 vermelho; motivo: 0 falta grave, 1 último homem

  // match.cpp
  void applyDue();
  std::string apply(const Command& c);  // vazio quando aceito, senão o motivo
  void makeSubstitutions();
  void startHalf(int kickOffTeam);
  std::int64_t periodTicks() const { return static_cast<std::int64_t>(period_ < 2 ? cfg_.halfSeconds : std::max(1, cfg_.halfSeconds / 3)) * kTickHz; }
  void announceStoppage();
  void endPeriod();
  void loseTime(double seconds) { lost_ += static_cast<std::int64_t>(seconds * kTickHz); }
  void nextKick();
  void kickDone(bool goal);
  std::vector<int> kickers(int team) const;
  void sealSafePoint();
  void emit(const char* type, int team, std::string detail);
  std::string who(int team, int i) const;
  // O que o atleta rende agora: atributos do elenco mais o dia, a moral e a torcida.
  const PlayerSpec& spec(int t, int i) const { return live_[t][static_cast<std::size_t>(field_[t][i].roster)]; }
  void feel(int team, double change) { mood_[team] = clamp(mood_[team] + change, -1.0, 1.0); }
  void updateLive();
  PlayerStats& stat(int t, int i) { if (period_ == 4) return idle_ = {}; return stats_[t][static_cast<std::size_t>(field_[t][i].roster)]; }
  // Única lista do que é estado: hash, bytes e inspeção percorrem esta mesma função.
  template <class Self, class V> static void visitState(Self& self, V&& v);
  template <class V> void visitSetup(V&& v) const;

  // Referencial da equipe: ataca para +x. Vale para pontos e velocidades, nos dois sentidos.
  Vec3 inField(Vec3 p) const { return {clamp(p.x, -halfL(), halfL()), clamp(p.y, -halfW(), halfW()), 0}; }
  double dir(int team) const { return period_ == 4 ? (team == kicker_ ? 1.0 : -1.0) : (team == 0) == (period_ % 2 == 0) ? 1.0 : -1.0; }  // nos pênaltis, todos no mesmo gol
  Vec3 own(int team, Vec3 p) const { const double d = dir(team); return {p.x * d, p.y * d, p.z}; }
  double halfL() const { return cfg_.pitchLength / 2; }
  double halfW() const { return cfg_.pitchWidth / 2; }
  bool inOwnBox(int team, Vec3 p) const;
  bool canAct(int t, int i) const { const Runner& r = field_[t][i]; return r.active && tick_ >= r.downUntil; }
  bool barred(int t, int i) const { return play_.barredTeam == t && play_.barredPlayer == i; }
  double topSpeed(int t, int i) const;
  double turnedAway(int t, int i, Vec3 to) const;  // 0 de frente para to, 1 de costas
  // Tudo de timeTo que não depende do destino, para quem pergunta por vários no mesmo instante.
  struct Pace { bool active; Vec3 from; double accel, top, ramp, wait, tail; };
  Pace paceOf(int t, int i) const;
  static double timeTo(const Pace& r, Vec3 p);
  double timeTo(int t, int i, Vec3 p) const { return timeTo(paceOf(t, i), p); }  // segundos para chegar ao alcance de p
  double pressureOn(int t, int i) const;      // 0 livre .. 1 cercado
  double offsideLine(int team) const;         // no referencial da equipe que ataca

  // contact.cpp
  void moveBall();
  void resolveContacts(Vec3 from);
  void touch(int t, int i, double miss);
  void noteTouch(int t, int i, bool deliberate, bool foot);
  void deflect(int t, int i, Vec3 normal);
  void control(int t, int i, double difficulty);
  void keeperTouch(int t, int i, double miss);
  void tackle(int t, int i);
  bool ballControlled() const;
  bool headingIn(int defending) const;
  bool rivalNear(int rival, Vec3 at) const;
  Vec3 around(const Runner& r, Vec3 vel) const;
  Vec3 keepIn(Vec3 from, Vec3 vel) const;
  void strike(int t, int i, Vec3 velocity, Vec3 spin, double cooldown);

  // decide.cpp
  void resolveDecision(const char* outcome, int player);
  double worth(Vec3 p) const;   // valor de ter a bola em p, no referencial de quem ataca
  double chance(Vec3 p) const;  // valor de finalizar de p, idem
  void actOnBall(int t, int i, double difficulty);
  void takeRestart();
  Option bestOption(int t, int i, double difficulty, bool restart, Restart kind);
  void execute(int t, int i, const Option& o, double difficulty);
  double passSafety(int t, int i, int j, Vec3 to, double v0, bool lofted, double difficulty) const;
  double groundSpeed(double dist, double arrival) const;
  Vec3 loftVelocity(Vec3 from, Vec3 to, double tan) const;

  // move.cpp
  void decideMovement();
  void predictBall();
  Reach reachBall(int t, int i) const;
  Vec3 boxRun(int team, int slot, Vec3 base) const;
  Vec3 anchor(int team, int slot, bool attacking) const;
  void order(int t, int i, Vec3 target, double effort, double arrive = 0);
  void attackShape(int t);
  void defendShape(int t, int presser);
  void press(int t, int i);
  void tryTackles(int t);
  void restartShape();
  void keeperMove(int t, int chaser);
  void keeperDive(int t);
  void movePlayers();
  void keepApart();

  // rules.cpp
  void checkBounds();
  void beginRestart(Restart r, int team, Vec3 spot, double seconds);
  void updateRestart();
  void keeperCatches(int t, int i);
  void award(int team, bool ownGoal, Id scorer);
  void score(int team, bool ownGoal, Id scorer, std::int64_t when);
  void foul(int t, int i, Id victim, double severity);  // vista como aconteceu
  void judge(int t, int i, Id victim, Look seen, Look truth);
  Ruling rule(int t, int i, Id victim, const Look& look) const;
  void punish(int t, int i, Id victim, const Ruling& r, Vec3 at, bool wrong);
  bool advantage(int t, Id victim, const Ruling& r, Vec3 at);
  void book(int t, int i);
  void sendOff(int t, int i, const char* reason);
  void showOwed();
  bool holds(const Command& c) const;
  double fate(int t, int i) const;
  void injure(int t, int i, const char* kind);
  void strains();
  int reserveFor(int t, int i) const;
  void coverGoal(int t);
  void openReview(ReviewKind kind, Id who, double seconds);
  void closeReview();
  bool offsideTouch(int t, int i);  // true quando o jogo parou
  void callOffside(int t, int i, Vec3 spot, double x, double line, std::int64_t pass, bool wrong);
  void clearOffside(int team);
  void lateFlag();
  void markOffside(int team, int passer);
  void endPass(int t, int i);
  int pickTaker(Restart r, int team, Vec3 spot) const;

  MatchConfig cfg_;
  std::array<TeamSheet, 2> sheets_;
  std::array<std::array<Runner, kOnPitch>, 2> field_{};
  std::array<Tactics, 2> tactics_{};
  std::array<std::vector<bool>, 2> used_{};
  std::array<int, 2> subs_{0, 0};
  std::array<int, 2> score_{0, 0};
  std::array<std::int64_t, 2> possessionTicks_{0, 0};
  std::array<std::vector<PlayerStats>, 2> stats_{};
  std::array<double, 2> mood_{0, 0};  // ânimo da equipe, movido pelo que acontece no jogo
  std::array<std::vector<double>, 2> day_{};  // o dia de cada atleta: sai da semente, não é estado
  std::array<std::vector<PlayerSpec>, 2> live_{};  // refeito em todo ponto seguro, não é estado
  Play play_{};
  Ball ball_{};
  Rng rng_;
  std::int64_t tick_{0};
  int period_{0};
  std::int64_t periodEnd_{0};  // fim do período, com os acréscimos já anunciados
  std::int64_t lost_{0};       // tempo perdido ainda não acrescentado
  bool announced_{false};
  int kicker_{0};              // disputa de pênaltis: equipe que cobra
  std::array<int, 2> regular_{0, 0};  // placar dos 90 minutos
  std::array<int, 2> shootoutGoals_{0, 0}, shootoutKicks_{0, 0};
  PlayerStats idle_{};         // a disputa de pênaltis não conta nas estatísticas

  std::int64_t acceptFrom_{0};  // menor receivedTick que ainda pode ser aplicado na hora certa
  std::uint64_t setupHash_{0};
  std::array<std::vector<std::uint32_t>, 2> seen_{};
  std::vector<Command> queue_;
  std::vector<Event> events_;
  std::uint64_t hash_{0};
  std::size_t sealedEvents_{0};
  std::vector<std::uint64_t> track_;
  std::vector<Future> future_;  // rascunho: refeito antes de cada uso, não é estado
  std::vector<Decision>* watch_{nullptr};  // só auditoria: fora de visitState de propósito
};

}  // namespace wfe
