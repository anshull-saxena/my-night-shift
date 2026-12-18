# Redact sensitive fields

Return a shallow copy of an object with case-insensitive keys matching password, token, secret, or api_key replaced by `[REDACTED]`. Preserve other values and do not mutate the input. Reject null, arrays, and non-objects.

```json
{"module":"redact","export":"redactSecrets","cases":[{"name":"sensitive values","args":[{"user":"sam","api_key":"abc","refreshToken":"xyz"}],"expected":{"user":"sam","api_key":"[REDACTED]","refreshToken":"[REDACTED]"}},{"name":"case insensitive","args":[{"PASSWORD":"pw","note":"ok"}],"expected":{"PASSWORD":"[REDACTED]","note":"ok"}},{"name":"empty object","args":[{}],"expected":{}},{"name":"reject array","args":[[]],"throws":"TypeError"}]}
```
