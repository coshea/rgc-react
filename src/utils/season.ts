/** Month (0-based) in which the site moves on to the new golf season. */
const SEASON_START_MONTH = 2; // March

/**
 * The golf season the site is showing. January and February still belong to
 * last year's season. Use this for anything about play (money list, wins,
 * tournaments, member lists). Dues are paid by calendar year, so they don't.
 */
export function getSeasonYear(now: Date = new Date()): number {
  const year = now.getFullYear();
  return now.getMonth() >= SEASON_START_MONTH ? year : year - 1;
}
