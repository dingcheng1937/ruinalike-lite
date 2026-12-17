export function combatPalette(highContrast = false, safe = false) {
  return {
    sky: highContrast ? '#182231' : '#101722',
    depth: highContrast ? '#33455f' : '#233044',
    danger: safe ? '#e69f00' : '#ef4444',
    guard: safe ? '#56b4e9' : '#00e5ff',
    healthy: safe ? '#56b4e9' : '#22c55e',
  };
}
