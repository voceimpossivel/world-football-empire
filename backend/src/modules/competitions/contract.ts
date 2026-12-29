export { cupRounds, doubleRoundRobin } from './draw.ts';
export {
  bracket, closeEdition, createEdition, createNextSeason, createTableRule, drawEdition, lockCalendar, recordResult, standings,
  type Draw, type Game, type GameResult, type NewEdition, type NewTableRule, type NextSeason, type Tie,
} from './service.ts';
export type { Standing, TableRule, Tiebreaker } from './standings.ts';
export { currentEntries, divisionsOf, editionHeads, pastEditions, seasonsOf, tableOf, type Division, type EditionHead, type PastEdition, type TableRow } from './read.ts';
