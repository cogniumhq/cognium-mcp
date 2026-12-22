export function formatTitle(title: string): string {
  return title.trim().toUpperCase();
}

export function legacyTitle(title: string): string {
  return formatTitle(title) + ' (legacy)';
}

function unreachedHelper(n: number): number {
  return n * 3;
}
