export function camelToSnake(str: string): string {
  // If already snake_case, return as-is
  if (str.includes('_')) return str;
  return str.replace(/([A-Z])/g, '_$1').toLowerCase();
}

const DATE_ONLY_KEYS = new Set([
  'date',
  'sale_date',
  'first_due_date',
  'promise_date',
  'due_date',
]);

const LOWERCASE_ENUM_KEYS = new Set([
  'role',
  'status',
  'type',
  'kind',
  'method',
  'platform',
  'state',
]);

export function serializeToSnakeCase(obj: any): any {
  if (obj === null || obj === undefined) return obj;

  if (typeof obj === 'bigint') {
    return Number(obj);
  }

  if (Array.isArray(obj)) {
    return obj.map(serializeToSnakeCase);
  }

  if (obj instanceof Date) {
    return obj.toISOString();
  }

  if (typeof obj === 'object') {
    if (typeof (obj as any).toNumber === 'function') {
      return (obj as any).toNumber();
    }

    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (key === 'passwordHash' || key === 'password_hash') {
        continue; // Never expose password hashes
      }

      const snakeKey = camelToSnake(key);

      // Check date-only columns
      if (DATE_ONLY_KEYS.has(snakeKey) && value) {
        if (value instanceof Date) {
          result[snakeKey] = value.toISOString().slice(0, 10);
        } else if (typeof value === 'string') {
          result[snakeKey] = value.slice(0, 10);
        } else {
          result[snakeKey] = value;
        }
        continue;
      }

      // Check lowercase enums
      if (LOWERCASE_ENUM_KEYS.has(snakeKey) && typeof value === 'string') {
        result[snakeKey] = value.toLowerCase();
        continue;
      }

      result[snakeKey] = serializeToSnakeCase(value);
    }
    return result;
  }

  return obj;
}
