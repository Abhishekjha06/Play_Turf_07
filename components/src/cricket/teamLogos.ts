import thunderStrikers from "./assets/team-logos/thunder_strikers.webp";
import royalBlazers from "./assets/team-logos/royal_blazers.webp";
import powerHitters from "./assets/team-logos/power_hitters.webp";
import shadowWarriors from "./assets/team-logos/shadow_warriors.webp";
import cricketTitans from "./assets/team-logos/cricket_titans.webp";
import pitchPredators from "./assets/team-logos/pitch_predators.webp";
import firestormXi from "./assets/team-logos/firestorm_xi.webp";
import boundaryBreakers from "./assets/team-logos/boundary_breakers.webp";
import ironGrip from "./assets/team-logos/iron_grip.webp";
import nightRiders from "./assets/team-logos/night_riders.webp";
import eliteChallengers from "./assets/team-logos/elite_challengers.webp";
import stormBlades from "./assets/team-logos/storm_blades.webp";
import victoryVipers from "./assets/team-logos/victory_vipers.webp";
import blueFlame from "./assets/team-logos/blue_flame.webp";
import risingLegends from "./assets/team-logos/rising_legends.webp";
import cricketCommanders from "./assets/team-logos/cricket_commanders.webp";

const teamLogos = [
  ["thunder striker", thunderStrikers],
  ["royal blazer", royalBlazers],
  ["power hitter", powerHitters],
  ["shadow warrior", shadowWarriors],
  ["cricket titan", cricketTitans],
  ["pitch predator", pitchPredators],
  ["firestorm", firestormXi],
  ["boundary breaker", boundaryBreakers],
  ["iron grip", ironGrip],
  ["night rider", nightRiders],
  ["elite challenger", eliteChallengers],
  ["storm blade", stormBlades],
  ["victory viper", victoryVipers],
  ["blue flame", blueFlame],
  ["rising legend", risingLegends],
  ["cricket commander", cricketCommanders],
] as const;

export function getTeamLogoImage(name: string): string | null {
  if (!name) return null;
  const lower = name.toLowerCase();
  return teamLogos.find(([label]) => lower.includes(label))?.[1] ?? null;
}
