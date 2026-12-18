export function redactSecrets(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('input must be an object');
  const output = {};
  for (const [key, value] of Object.entries(input)) output[key] = /password|token|secret|api[_-]?key/i.test(key) ? '[REDACTED]' : value;
  return output;
}
