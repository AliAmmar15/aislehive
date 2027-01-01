# Register files

What AisleHive can read from a register's item list and sales report, and what is still a guess.

**No real store file has been collected yet.** Everything below that is marked as a guess must be checked against exports from at least three stores before it is trusted (step 1 of the build order). `samples/item-list.csv` and `samples/sales-report.csv` are made up.

## What it reads

- CSV and other text tables, separated by commas, tabs, semicolons or `|`. Saved as UTF-8, UTF-16 or older Windows text.
- Excel `.xlsx`. Formulas and macros are never run.
- Not older Excel `.xls`, PDF or web pages. The app says how to save those as CSV.
- Up to 5 MB and 50,000 rows.

Clover says [its inventory spreadsheet](https://docs.clover.com/docs/importing-inventory) is `.xls` or `.xlsx`, which is why Excel files are read. Its column headings weren't checked.

## Item list: columns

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

## Item list: rules

- **Who:** only an admin using their own login can upload, because the file holds costs. Admins and managers see Products. Costs and margins need a personal login.
- **Same product:** matched by item number, then barcode without its starting zeros, then exact name. A name alone only matches a product with no number of its own, unless the row has none either.
- **Left out, and listed:** rows without a name, headings and totals, rows that share an item number or barcode with different details, and barcodes that belong to another product.
- **Left as it was:** an empty, $0.00 or unclear price or cost, such as "2/3.00". A file never erases a price.
- **Never deleted:** products missing from a newer file are marked, not removed.
- **Rounded:** amounts with more than two decimals go to the nearest cent, and the app says how many.
- **Kept:** who uploaded the file, when, its name, and the row each price and cost came from. The file itself isn't stored.

## Sales report: what registers say they export

Read from public help pages on January 1, 2027. None was checked against a real file.

| Register | Columns its help page lists | Date on each row |
| --- | --- | --- |
| [CStoreOffice](https://help.petrosoftinc.com/Content/Reports/Accounting_Reports/item_sales_data_export.htm) | StationID, UPC, Item Description, Qty, Total Amount | No |
| [Loyverse](https://help.loyverse.com/help/sales-item-report-back-office) | SKU, Category, Items sold, Gross sales, Refunds, Discounts, Net sales, Cost of goods and more | No |
| [Lightspeed (ShopKeep)](https://shopkeep-support.lightspeedhq.com/hc/en-us/articles/47442968135067-Sales-by-Item-report) | Item, Department, SKU, Quantity Sold, Last Sold Date, Net Sales and more | No, only the last sold date |
| [Square](https://squareup.com/help/us/en/article/8363-view-item-category-and-modifiers-sales-reports) | Item name, Quantity sold, Gross sales, Net sales | Not listed |

So most reports don't say which days they cover. AisleHive looks for dates in the title lines and always lets a person check or choose them.

## Sales report: columns

| Detail | Headings it looks for (guesses, full list in `lib/sales-import.ts`) |
| --- | --- |
| Name, needed | Item Name, Product Name, Description, Name |
| Sales amount, needed | Net Sales first, then Sales Amount, Total Sales, Total Amount, Gross Sales |
| How many sold | Quantity Sold, Items Sold, Units Sold, Qty |
| Date | Date, Sale Date, Business Date. Never "Last Sold Date" |
| Barcode, item number, department, size | The same as an item list |

## Sales report: rules

- **Who:** only an admin using their own login can upload or undo. Admins, managers and accounting see Sales with their own login. With a PIN, and for team members, the server sends no sales at all.
- **Each day counts once.** A newer report for the same days replaces the older one, which is kept. The same file is refused while it still counts.
- **Several days in one total** can't be split. A report for only some of those days is refused until the earlier one is undone.
- **Undo** takes an upload out of the totals and brings back what it replaced. Nothing is deleted.
- **The report's own total** is compared with ours and never added. A difference is shown before saving.
- **Left out, and listed:** rows with an unclear or missing amount, and dates that are unclear or haven't happened. Items that didn't sell aren't saved.
- **Repeated rows all count,** because the same item can sell twice.
- **Rung without an item:** a row without a name, number or barcode, or one named after a department or a general button such as "Misc". From 10% of a department's sales, the Sales tab marks it too high. That limit is the plan's starting guess.
- **Products** are matched by item number, then barcode without its starting zeros, then exact name. Sales that match nothing still count, and join their product when a newer item list has it.
- **Dates** are read the US way, so 3/4 is March 4. Times are ignored.

## To find out from real files

- Which headings each register really uses, and whether costs are exported at all.
- Whether cost means one or a case.
- Whether one product can have several barcodes. AisleHive keeps one for now.
- Whether barcodes come without their last digit.
- Sale prices, multi-buy prices, items sold by weight and bottle deposits. None are read yet.
- Whether sales reports show net or gross sales, and how refunds, lottery, deposits and tax appear in them.
- What general buttons are called.
- Whether a register can export a date on each row, and when its business day ends.
