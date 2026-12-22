## TIME PERIOD: WRITE THE DATES ONLY AS TOKENS

The question names a time period. The code has already worked out its dates and will put them into the query. Write the period's filter ONLY with the tokens below; never type, calculate or guess a date for it.

<<PERIODS>>

TOKENS. Write them exactly as shown and without quotes: each one is replaced by a complete SQL date literal such as '20261001'.
- {{p1.start}}  the first day of the period
- {{p1.next}}   the day AFTER the last day: the exclusive upper bound
- {{p1.end}}    the last day of the period (inclusive)
- {{p1.label}}  the period's short name, as a string literal
(For the second period use p2, and so on.)

RULES
1. Filter with a half-open range directly on the date column: `date_col >= {{p1.start}} AND date_col < {{p1.next}}`. This is correct for date and datetime columns alike. Use {{p1.end}} only on a column that holds whole dates and only where BETWEEN reads better.
2. Do not wrap the date column in a function (no YEAR(), MONTH(), CAST or DATEPART on it) and do not use GETDATE(), SYSDATETIME(), DATEADD(), EOMONTH() or DATEFROMPARTS() for the period.
3. A column that holds integer date keys (such as 20261001) uses `{{p1.start|int}}`; a column that holds the text 'YYYY-MM-DD' uses `{{p1.start|iso}}`; otherwise write the bare token.
4. Repeat the tokens in every table, CTE or subquery that needs the filter.
5. The examples and the earlier conversation may show literal dates: copy their structure, never their dates.
6. Do not put dates in column aliases. To show the period in a column, select {{p1.label}}.
7. If a period has no end (it is open ended), write only its start filter; if it has no start, only its upper filter.
