# Register files

What AisleHive can read from a register's item list, and what is still a guess.

**No real store file has been collected yet.** Everything below that is marked as a guess must be checked against exports from at least three stores before it is trusted (step 1 of the build order). `samples/item-list.csv` is made up.

## What it reads

- CSV and other text tables, separated by commas, tabs, semicolons or `|`. Saved as UTF-8, UTF-16 or older Windows text.
- Excel `.xlsx`. Formulas and macros are never run.
- Not older Excel `.xls`, PDF or web pages. The app says how to save those as CSV.
- Up to 5 MB and 50,000 rows.

Clover says [its inventory spreadsheet](https://docs.clover.com/docs/importing-inventory) is `.xls` or `.xlsx`, which is why Excel files are read. Its column headings weren't checked.

## Columns

| Detail | Headings it looks for (guesses, full list in `lib/register-file.ts`) |
| --- | --- |
| Name, needed | Item Name, Product Name, Description, Name |
| Size, added to the name | Size, Pack Size, Variation Name |
| Barcode | Barcode, UPC, GTIN, EAN, Product Code |
| Item number, the register's own | Item Number, Item ID, SKU, PLU |
| Department | Department, Dept, Category |
| Vendor | Vendor, Supplier, Default Vendor Name |
| Selling price | Price, Retail, Retail Price, Selling Price |
| Cost for one | Cost, Unit Cost, Item Cost |

A person checks the matches before anything is saved and can change each one. The next file with the same headings starts from their answer. "Case cost" isn't matched, because it isn't the cost of one.

## Rules

- **Who:** only an admin using their own login can upload, because the file holds costs. Admins and managers see Products. Costs and margins need a personal login.
- **Same product:** matched by item number, then barcode without its starting zeros, then exact name. A name alone only matches a product with no number of its own, unless the row has none either.
- **Left out, and listed:** rows without a name, headings and totals, rows that share an item number or barcode with different details, and barcodes that belong to another product.
- **Left as it was:** an empty, $0.00 or unclear price or cost, such as "2/3.00". A file never erases a price.
- **Never deleted:** products missing from a newer file are marked, not removed.
- **Rounded:** amounts with more than two decimals go to the nearest cent, and the app says how many.
- **Kept:** who uploaded the file, when, its name, and the row each price and cost came from. The file itself isn't stored.

## To find out from real files

- Which headings each register really uses, and whether costs are exported at all.
- Whether cost means one or a case.
- Whether one product can have several barcodes. AisleHive keeps one for now.
- Whether barcodes come without their last digit.
- Sale prices, multi-buy prices, items sold by weight and bottle deposits. None are read yet.
