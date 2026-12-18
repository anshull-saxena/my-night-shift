# Date window

Given an ISO calendar date (`YYYY-MM-DD`) and a positive integer number of days, return the inclusive UTC date window ending on the supplied date. Invalid dates or day counts throw TypeError.

```json
{"module":"date-window","export":"dateWindow","cases":[{"name":"two-week window","args":["2024-03-15",14],"expected":{"start":"2024-03-02","end":"2024-03-15"}},{"name":"one day","args":["2024-01-01",1],"expected":{"start":"2024-01-01","end":"2024-01-01"}},{"name":"leap day","args":["2024-03-01",2],"expected":{"start":"2024-02-29","end":"2024-03-01"}},{"name":"impossible date","args":["2023-02-29",1],"throws":"TypeError"}]}
```
