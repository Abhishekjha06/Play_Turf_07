const logoBase = '/assets/';

export const teamCatalogue = [
  { id: 'thunder-strikers', name: 'Thunder Strikers', logo: logoBase + 'thunder_strikers.png', legacyMatch: 'thunder striker' },
  { id: 'royal-blazers', name: 'Royal Blazers', logo: logoBase + 'royal_blazers.png', legacyMatch: 'royal blazer' },
  { id: 'power-hitters', name: 'Power Hitters XI', logo: logoBase + 'power_hitters.png', legacyMatch: 'power hitter' },
  { id: 'shadow-warriors', name: 'Shadow Warriors', logo: logoBase + 'shadow_warriors.png', legacyMatch: 'shadow warrior' },
  { id: 'cricket-titans', name: 'Cricket Titans', logo: logoBase + 'cricket_titans.png', legacyMatch: 'cricket titan' },
  { id: 'pitch-predators', name: 'Pitch Predators', logo: logoBase + 'pitch_predators.png', legacyMatch: 'pitch predator' },
  { id: 'firestorm-xi', name: 'Firestorm XI', logo: logoBase + 'firestorm_xi.png', legacyMatch: 'firestorm' },
  { id: 'boundary-breakers', name: 'Boundary Breakers', logo: logoBase + 'boundary_breakers.png', legacyMatch: 'boundary breaker' },
  { id: 'iron-grip', name: 'Iron Grip CC', logo: logoBase + 'iron_grip.png', legacyMatch: 'iron grip' },
  { id: 'night-riders', name: 'Night Riders', logo: logoBase + 'night_riders.png', legacyMatch: 'night rider' },
  { id: 'elite-challengers', name: 'Elite Challengers', logo: logoBase + 'elite_challengers.png', legacyMatch: 'elite challenger' },
  { id: 'storm-blades', name: 'Storm Blades', logo: logoBase + 'storm_blades.png', legacyMatch: 'storm blade' },
  { id: 'victory-vipers', name: 'Victory Vipers', logo: logoBase + 'victory_vipers.png', legacyMatch: 'victory viper' },
  { id: 'blue-flame', name: 'Blue Flame XI', logo: logoBase + 'blue_flame.png', legacyMatch: 'blue flame' },
  { id: 'rising-legends', name: 'Rising Legends', logo: logoBase + 'rising_legends.png', legacyMatch: 'rising legend' },
  { id: 'cricket-commanders', name: 'Cricket Commanders', logo: logoBase + 'cricket_commanders.png', legacyMatch: 'cricket commander' },
] as const;

export type CatalogueTeam = (typeof teamCatalogue)[number];
export type TeamChoice = { name: string; identity: CatalogueTeam | null };

const teamsByName = new Map<string, CatalogueTeam>(
  teamCatalogue.map((team) => [team.name.toLowerCase(), team]),
);

// Saved rooms currently carry names only. Match whole names to avoid
// assigning unrelated custom team names a crest based on a partial match.
export function savedTeam(name: string): TeamChoice {
  return { name, identity: teamsByName.get(name.trim().toLowerCase()) ?? null };
}
