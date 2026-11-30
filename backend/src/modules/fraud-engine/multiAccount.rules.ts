export interface SharedResourceResult {
  flagged: boolean;
  distinctUserCount: number;
  userIds: string[];
}

/**
 * Multiple distinct users trading from the same IP or device fingerprint
 * within the lookback window is a strong signal of ban evasion / account
 * farming. A single shared IP (e.g. NAT'd household/office) is tolerated up
 * to `maxAllowedUsers`.
 */
export function checkSharedResource(userIds: string[], maxAllowedUsers = 2): SharedResourceResult {
  const distinct = Array.from(new Set(userIds));
  return {
    flagged: distinct.length > maxAllowedUsers,
    distinctUserCount: distinct.length,
    userIds: distinct,
  };
}
