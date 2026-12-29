export { submitCommand, completeMatch, verifyReplay, type CommandInput } from './service.ts';
export { matchView, matchesOfFixtures, scorelessByEdition, type MatchView, type MatchSummary } from './read.ts';
export {
  FORMATIONS, forgetLineups, openingOrders, preferredLineups, savePreferred,
  type LineupOrders, type PreferredLineup,
} from './preferred.ts';
