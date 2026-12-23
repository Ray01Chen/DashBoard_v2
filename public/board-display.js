/** Browser-only display preferences; never part of production CONFIG. */
export const boardDisplayDefaults = {
  header: true,
  filters: true,
  group: true,
  countdown: true,
  trend: false,
  share: false,
  rotation: 0,
};
export function boardDisplayPreferences(saved) {
  return Object.fromEntries(
    Object.entries(boardDisplayDefaults).map(([key, fallback]) => {
      // The retired portrait layout must not opt anyone into screen rotation.
      if (key === 'rotation') return [key, saved?.rotation === 90 ? 90 : 0];
      return [key, typeof saved?.[key] === 'boolean' ? saved[key] : fallback];
    }),
  );
}
