# Fixture guide

Every account, reference and movement is synthetic. Each of the five directories contains five files. The hand-specified [truth table](truth.json) is separate from the parser and supplies no inputs to normal CLI parsing or reconciliation. Never regenerate expected values from the implementation under test.

## Reading the oracle

Each row identifies a file, title, currency, signed opening, net and closing cents, ordered movement amounts, value dates, references and expected error. All amounts are integer strings. IIF includes a nested array of signed offsets for each bank entry. A currencies array overrides the account currency per row for the mixed case. Null means unavailable. A malformed document has no accepted rows. Negative examples describe the actual faulty inputs, including the misreported close.

## Supported profiles

Supply a single UTF-8 regular file up to 1 MiB, optionally with BOM, using LF or CRLF. Use only EUR, GBP, USD, CAD, CHF, SEK, NOK, DKK or PLN. No currency conversion is attempted. A reference must begin with an ASCII letter or digit and contain only letters, digits, period, hyphen or underscore. Comparisons are case-sensitive.

| Family | Profile and cases |
| --- | --- |
| [MT940](mt940/year-turn.mt940) | One statement with `:20:`, `:25:`, `:28C:`, `:60F:`, paired `:61:` and single-line `:86:` records, then `:62F:`. Comma decimals. Credits and RD add to the balance. Debits and RC subtract. YY means 2000–2099. An optional MMDD booking date uses the nearest valid date around the value date, defaulting to that date when omitted. A second reference after `//` is independently checked. |
| [camt.053.001.08](camt053/sepa.xml) | Exact default namespace, one Document / BkToCstmrStmt / Stmt, OPBD then CLBD, booked entries with unsigned amounts, CRDT or DBIT signs and both dates. Follow the exact field order and attribute spelling in the example. Only five predefined XML entities are accepted. Prefixed elements, extra fields, DTDs, comments, numeric entities, partial documents and pending entries are rejected. |
| [QIF](qif/travel.qif) | One !Account block and !Type:Bank. Each movement has D, T, N and P fields in order, then a caret. US dates, optional correctly grouped thousands, zero to two decimal digits, leading minus for debits. Includes leap day, sub-unit corrections and quoted payees. |
| [IIF](iif/invoice.iif) | Tab-delimited account and transaction headers, Bank TRNS, at least one non-bank SPL, ENDTRNS. CHECK for negative and DEPOSIT for positive bank movements. Offsets share date, type and reference with their parent. Each group must sum to zero independently. Only the TRNS amount affects the statement balance. |

QIF and IIF use an explicit **benchmark convention**. The QIF account description and IIF ACCNT DESC contain `Control EUR 555.00 515.25` or equivalent, in the order currency, opening, closing. These controls are supplied independently of the movements. Ordinary files without the convention cannot establish the same balance check. Dates in these two profiles are MM/DD/YYYY.

## Fault catalogue

| File | Expected code | Why the export stops |
| --- | --- | --- |
| [cent.mt940](faults/cent.mt940) | BALANCE | The reported close is one cent too high. |
| [truncated.xml](faults/truncated.xml) | XML | A nonstandard entity and missing end tags. Separate tests exercise each defect alone. |
| [mixed.xml](faults/mixed.xml) | CURRENCY | A USD debit appears in a GBP account. |
| [duplicate.qif](faults/duplicate.qif) | DUPLICATE | Two movements share a reference despite a correct ending balance. |
| [split.iif](faults/split.iif) | SPLIT | A deposit offsets by one cent too little while the bank total still balances. |
