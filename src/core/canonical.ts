// All object keys in the simulation contract are named ASCII fields. Arrays
// retain their order, including order of admission, loot sites and inputs.
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, field) => {
    if (typeof field === 'number' && !Number.isSafeInteger(field)) {
      throw new TypeError('A replay number must be a safe integer');
    }
    if (field && typeof field === 'object' && !Array.isArray(field)) {
      const sorted: Record<string, unknown> = Object.create(null);
      for (const key of Object.keys(field).sort()) sorted[key] = field[key];
      return sorted;
    }
    return field;
  });
}
