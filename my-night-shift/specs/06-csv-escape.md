# CSV field escaping

Format one value as a CSV field. Convert null/undefined to an empty field; quote values containing comma, quote, CR, or LF and double embedded quotes. Other values use String conversion.

```json
{"module":"csv-escape","export":"escapeCsvField","cases":[{"name":"plain field","args":["north"],"expected":"north"},{"name":"comma","args":["north,south"],"expected":"\"north,south\""},{"name":"embedded quote","args":["say \"hi\""],"expected":"\"say \"\"hi\"\"\""},{"name":"null field","args":[null],"expected":""}]}
```
