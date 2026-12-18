# Pagination

Build a page descriptor for a zero-based page index and positive page size. Items must be a non-negative integer and page and size must be non-negative/positive integers respectively. Return offset, limit, and totalPages (zero when there are no items); reject invalid arguments.

```json
{"module":"pagination","export":"paginate","cases":[{"name":"middle page","args":[53,2,10],"expected":{"offset":20,"limit":10,"totalPages":6}},{"name":"partial final page","args":[21,2,10],"expected":{"offset":20,"limit":10,"totalPages":3}},{"name":"no results","args":[0,0,25],"expected":{"offset":0,"limit":25,"totalPages":0}},{"name":"invalid page index","args":[4,-1,10],"throws":"TypeError"}]}
```
