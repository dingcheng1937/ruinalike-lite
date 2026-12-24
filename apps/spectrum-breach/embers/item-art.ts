// Local silhouettes for the field materials that have no base-game sprite.
const marks: Record<string, string> = {
  grip: 'M10 46L40 16L47 23L17 53Z M33 10L54 31 M16 40L23 47 M22 34L29 41 M28 28L35 35',
  guard: 'M10 20Q32 14 54 20L51 29L35 27L31 54L24 53L26 27L11 30Z',
  rest: 'M10 14V44H52V32H25V14Z M34 23H54 M44 13L54 23L44 33',
  sling: 'M10 37Q38 -2 53 16Q59 30 21 53Z M14 35L31 49 M32 16L48 32',
  ratchet: 'M10 32L23 12H44L55 32L44 52H23Z M26 32L30 25H37L41 32L37 39H30Z M30 10V19',
  scope: 'M13 35L38 11L54 27L29 51Z M35 15L50 30 M17 32L32 47 M14 40L8 46L18 56L24 50',
  clip: 'M14 12L38 7L50 48L26 54Z M27 48L46 43 M21 22L38 18 M23 30L40 26',
  scrap: 'M10 32L28 9L51 14L56 33L32 53L15 46Z M20 32L32 18L47 20 M24 37L39 41',
  cloth: 'M13 13Q29 22 46 11L53 41L42 49L36 44L26 50L12 44Z M15 27Q31 38 48 24 M18 36L30 42',
  plank: 'M6 42L42 6L57 21L21 57Z M19 43L39 23 M30 42L51 21 M13 41L24 30',
  string: 'M52 45Q32 58 16 41C0 23 36 4 45 17S34 49 20 36S43 13 40 29Q32 43 25 32L31 28',
  sticks: 'M8 40L40 8M15 46L47 14M22 52L54 20M29 55L56 28 M16 25L39 47 M19 21L43 43',
  trigger: 'M7 16L51 10L56 23L38 27L42 48L29 53L21 31L9 31ZM17 32Q13 44 28 40',
  parts: 'M8 19L31 8L55 20L55 44L31 56L8 44Z M8 19L32 31L55 20M32 31V56 M20 14L43 25V34',
  bow: 'M6 12Q32 52 58 12L6 12 M32 40V5 M27 10L32 5L37 10',
  crossbow: 'M27 55L30 16H34L37 55Z M5 29Q32 1 59 29L32 41Z M32 33V6 M27 11L32 6L37 11',
  arrow: 'M9 55L54 10 M50 22L54 10L42 14 M10 43L10 54L21 54 M16 37L16 48L27 48',
  bolt: 'M14 50L48 16 M47 29L50 14L35 17 M14 40L14 50L24 50',
  piercer: 'M10 54L49 15 M47 32L55 9L32 17Z M11 41L10 54L23 53',
};
export function itemArt(id: string) {
  const d = marks[id];
  if (!d) return;
  const color = ['scrap', 'trigger'].includes(id)
    ? '#b2d0dd'
    : id === 'cloth'
      ? '#e2dad0'
      : '#e8bc7f';
  return (
    'data:image/svg+xml,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 68"><path stroke="' +
        color +
        '" fill="' +
        color +
        '" fill-opacity=".18" stroke-linecap="round" stroke-width="3.6" stroke-linejoin="round" d="' +
        d +
        '"/></svg>',
    )
  );
}
