# Slugify

Convert a human-readable label into a stable URL slug. Trim surrounding whitespace, lowercase, replace runs of non-ASCII-alphanumeric characters with one hyphen, and remove leading/trailing hyphens. Non-string input is rejected.

```json
{"module":"slugify","export":"slugify","cases":[{"name":"words and punctuation","args":["  Hello, World!  "],"expected":"hello-world"},{"name":"collapse separators","args":["A---B__C"],"expected":"a-b-c"},{"name":"empty after cleanup","args":[" *** "],"expected":""},{"name":"non-string input","args":[42],"throws":"TypeError"}]}
```
