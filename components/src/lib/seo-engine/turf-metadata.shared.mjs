export function turfMetadata(turf) {
  const place = [...new Set([turf.locality?.trim(), turf.city?.trim()].filter(Boolean))].join(", ");
  const location = place ? ` in ${place}` : "";
  return {
    title: `Book ${turf.name}${location} | PlayTurf`,
    description: `Explore ${turf.name}${location}. View venue details and check booking options on PlayTurf.`,
    h1: turf.name,
  };
}
