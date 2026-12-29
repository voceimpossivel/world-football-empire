export { submitCommand, completeMatch, verifyReplay, type CommandInput } from './service.ts';
export { recordAttendance, type Attendance } from './attendance.ts';
export { matchView, matchesOfFixtures, scorelessByEdition, type MatchView, type MatchSummary } from './read.ts';
export {
  FORMATIONS, forgetLineups, openingOrders, preferredLineups, savePreferred,
  type LineupOrders, type PreferredLineup,
} from './preferred.ts';
export { createMatches, minutesPlayed, type NewMatch, type LineupPlayer } from './create.ts';
