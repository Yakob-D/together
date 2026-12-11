/** Pose-count rules, shared by the server and the browser (no Node imports here). */

export const MIN_POSES = 2;
export const MAX_POSES = 6;
export const DEFAULT_POSES = 4;
export const POSE_CHOICES = Array.from({ length: MAX_POSES - MIN_POSES + 1 }, (_, i) => MIN_POSES + i);

export function isValidPoseCount(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= MIN_POSES && n <= MAX_POSES;
}

const WORDS = ["zero", "one", "two", "three", "four", "five", "six"];

/** "four", "six", ... for copy like "Take your four". */
export function poseWord(n: number): string {
  return WORDS[n] ?? String(n);
}
