export function paginate(totalItems, page, pageSize) {
  if (!Number.isInteger(totalItems) || totalItems < 0 || !Number.isInteger(page) || page < 0 || !Number.isInteger(pageSize) || pageSize <= 0) throw new TypeError('invalid pagination arguments');
  return { offset: page * pageSize, limit: pageSize, totalPages: Math.ceil(totalItems / pageSize) };
}
