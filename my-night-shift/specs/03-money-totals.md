# Money totals

Sum integer-cent line items and apply an integer-cent discount, never using floating-point currency. Inputs must be an array of non-negative integer cents and a discount between zero and the gross total. Return gross, discount, and net cents; reject malformed amounts.

```json
{"module":"money-totals","export":"totalCents","cases":[{"name":"ordinary cart","args":[[1299,250,451],300],"expected":{"grossCents":2000,"discountCents":300,"netCents":1700}},{"name":"no discount","args":[[99,1],0],"expected":{"grossCents":100,"discountCents":0,"netCents":100}},{"name":"zero-value items","args":[[0,0],0],"expected":{"grossCents":0,"discountCents":0,"netCents":0}},{"name":"discount exceeds gross","args":[[500],501],"throws":"TypeError"}]}
```
