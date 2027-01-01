# AisleHive: MVP and full product plan

Dec 26, 2026

## What we are building

The store’s own AI manager: a phone-first web app that works for whoever runs the store. It connects to the existing register, watches sales, deliveries, costs, inventory and vendor credits, says what needs attention, and prepares the fix.

- **Settled:** no register or POS device. The app connects to the POS the store already has.
- **Settled:** the hive mind is the core of the product.
- **Assumed:** the first stores are small independent groceries in the US, with one to three locations.
- **MVP hive mind:** everything inside one store works together from the first day.
- **Full hive mind:** stores that opt in also learn from each other, without sharing prices or costs.

How it fits together:

1. The existing register (sales, items, prices), the back door (invoices, delivery counts) and the store floor (counts, expiration, waste) feed the store hive mind.
2. The hive mind checks each fact against the others.
3. It handles small things within the owner's limits and puts the rest on the Dashboard for approval.
4. The result is an action: a credit, price or stock fix.

## The AI manager, tabs and roles

The AI manager is the center of the app, and the tabs are where people see the detail behind what it says.

### What the AI manager does

- **Watches:** checks sales, deliveries, costs, stock and credits against each other all day.
- **Briefs:** starts each day with the few things that matter most.
- **Prepares:** drafts the claim, price change, order or task.
- **Answers:** replies to questions such as “What should I order for the weekend?” The MVP answers from the store’s own data; planning questions come in stage 3.
- **Acts:** handles small things alone within limits the owner sets, and gets approval for everything else.

### What it may do alone

| Level | Examples | Starts in |
| --- | --- | --- |
| Does alone | File invoices, match items it is sure about, ask for a recount, remind staff, pause unreliable alerts | MVP |
| Alone within limits, off until the owner turns it on | Send small claims to approved vendors, follow up on unpaid claims | MVP |
| Alone within limits, off until the owner turns it on | Small price changes on the register | Stage 2 |
| Alone within limits, off until the owner turns it on | Reorder regular items within a budget | Stage 3 |
| Always asks | Payments, new vendors, large claims or orders, disputes, deleting records, staff access, changing its own limits | Always |

### Limits the owner sets

These starting values are suggestions to test with real stores.

| Action | Suggested limit |
| --- | --- |
| Vendor claim | Up to $25 each and $100 a day, with photo proof and a clear count |
| Claim follow-up | One reminder a week, three at most |
| Price change | Up to 5% per item, never below cost, once a week at most |
| Reorder | Regular items only, within a weekly budget for each vendor |

### How it earns more freedom

1. Every store starts with outside actions switched off.
2. After 20 approvals in a row without an edit, the AI manager offers to handle that kind of action alone.
3. The owner accepts, changes the limit or says no.
4. One reversed or incorrect action switches that permission back to asking.

### Safeguards

- **Waiting time:** outside messages wait 30 minutes, so the owner can cancel them.
- **Daily list:** the briefing shows everything it did alone and why.
- **Undo:** changes inside the app can be reversed. A sent message cannot, so it gets a correction instead.
- **Pause button:** one tap stops all independent actions.
- **Unsure means ask:** a blurry invoice, unusual amount or conflicting number always goes to a person.
- **Messages are not commands:** a vendor’s email or invoice cannot tell the AI manager what to do.

### Personality

Each owner chooses how the AI manager talks during setup and can change it at any time. The style changes the wording only, never the facts, limits or alerts.

| Style | How the same news sounds |
| --- | --- |
| Direct (default) | “Bread was 2 trays short. $9.80 claim ready.” |
| Friendly | “Good morning! The bread delivery was 2 trays short, so I got a $9.80 claim ready for you.” |
| Detailed | “Bread: billed 12 trays, counted 10. At $4.90 each, the claim is $9.80. Photo attached.” |

- The owner can give it a name and choose its language.
- Each person can pick a style for their own screen. Until they do, they get the owner’s choice.
- Urgent alerts are always short, whatever the style.
- Messages to vendors have a separate setting and stay polite and professional.
- It says it is an AI whenever someone asks, and vendor messages it sends alone say they come from the store’s assistant.

### Memory

| It remembers | Example | How it learns |
| --- | --- | --- |
| Owner’s choices | “Prices end in 9” | The owner says it, or confirms a pattern it noticed |
| Store habits | “Fridays are busiest” | Sales history |
| Vendor behavior | “Often short on Mondays” | Deliveries and claims |
| Past answers | “Ignore small differences on produce” | Reasons given when dismissing cards |

- **Visible:** a “What I know” page in Settings lists everything it remembers and where it came from.
- **Correctable:** the owner can edit or delete any item.
- **Confirmed:** it asks before turning a pattern into a rule.
- **Private:** one store’s memory is never used for another store.
- **Professional:** it does not build opinions about individual employees or store personal details from chats.

### Tabs

| Tab | What it holds for a store | Starts in |
| --- | --- | --- |
| Dashboard | The Today briefing, sales and alerts, arranged by role | MVP |
| Sales | Daily totals and item sales from the store’s existing POS | MVP |
| Inventory | Estimated stock, quick counts, low stock, waste | MVP for counted items; whole store in stage 3 |
| Products | Prices, costs, margins, expiration dates | MVP |
| Deliveries | Vendor deliveries, counts and proof | MVP |
| Invoices | Vendor bills, what was received, and credits owed | MVP |
| Team | Staff, roles and access; tasks later | MVP |
| POS connection | Which register is linked, last update, any errors | MVP |
| Reporting | Weekly money found and recovered first; full reports later | MVP, simple |
| Orders | Suggested and placed orders to vendors | Stage 3 |
| Accounting | Bills, credits and daily sales, exported to the store’s accounting software | Stage 3 |
| Customers | Accounts for regulars, restaurants or house charges | Optional add-on |
| Drivers and routes | For stores that deliver to their own customers | Optional add-on |

Optional tabs stay hidden until a store turns them on, so a small market is not buried in screens it never uses.

### Roles

| Role | Can see and do |
| --- | --- |
| Admin (usually the owner) | Everything, including settings, access and approval limits |
| Manager | Daily operations, reports and approvals up to the admin’s limit |
| Accounting or controller | Invoices, credits, costs and financial reports |
| Team leader | Their team’s tasks, deliveries and counts |
| Team member | Receiving, counting and tasks assigned to them; no costs or profit |
| Driver | Only their own route, stops and delivery proof |

The MVP needs four of these: admin, manager, accounting and team member. Team leader arrives with tasks, and driver arrives with the delivery add-on.

### A day in the app

**Team member**

1. A bread truck arrives. They tap their name, enter a PIN and photograph the invoice.
2. The app lists the lines to count. Two trays are missing, so they tap Short and take a photo.
3. The app tells them to have the driver note it before leaving.
4. After finishing, they open a case and find crushed loaves. They report it with a note and, if they can, a photo. The numbers stay the same.
5. Later, they do a 10-item count and log two broken jars as waste.

**Manager**

1. The shortage alert arrives while the driver is still there, so they can step in.
2. They open Review, confirm one unclear invoice line and approve four new shelf prices.
3. They enter those prices in the register. In stage 2, the app sends them.
4. They accept or dismiss a problem a team member found after a delivery was finished. If a count was wrong, they correct it themselves.
5. Before leaving, they see which deliveries were not checked.

**Owner (admin)**

1. The morning briefing shows what needs a decision and what the AI manager did alone.
2. They approve one large claim and cancel a small one during its waiting time.
3. They ask, “Which vendor owes me the most?” and open the proof.
4. On Monday, the weekly page shows money found, money recovered and waste.

**Accounting**

1. They open Invoices and see which bills match what was received.
2. They hold a bill with an open claim.
3. They match a vendor’s credit to its claim, which marks it paid.
4. They export the week’s bills and credits as a file.

**Later roles**

- **Team leader:** assigns counts and tasks in the morning, then checks what is unfinished.
- **Driver:** opens today’s route, delivers each stop and records a photo or signature.

## MVP plan

The MVP does one loop well: a delivery arrives, the app checks it against the invoice and register data, and the owner approves what to do next.

Three parts are built in depth: **Deliveries, Inventory and the AI manager**. The other tabs start as simple lists, so the first version stays small enough to finish.

### Screens

| Screen | Who uses it | What it does | Depth |
| --- | --- | --- | --- |
| Dashboard | Everyone, by role | Three to seven cards, most important first. Each shows the reason and has Approve, Edit and Dismiss. | Deep |
| Ask | Admin, manager, accounting | Chat with the AI manager about the store’s own data. | Deep |
| Deliveries | Team member, manager | Photograph the invoice, count lines, mark problems, add expiration dates. After finishing, only an admin or manager corrects billed or received numbers. Team members report what they find later, and a manager accepts or dismisses it. | Deep |
| Inventory | Team member, manager | Quick counts, stock estimates, low stock, and a waste button with a reason. | Deep |
| Review | Manager | Fix unclear invoice lines, match items, confirm case sizes, approve new prices. | Deep |
| Invoices and credits | Admin, manager, accounting | Bills, claims with photo proof, and each claim’s status through to paid. | Medium |
| Products | Manager | Price, cost, margin, vendor, agreed vendor price, item type. | Simple |
| Sales | Admin, manager, accounting | Daily totals, top items, slow items, and the share of sales rung without an item. | Simple |
| Reporting | Admin, manager, accounting | One weekly page: money found, money recovered, waste, open claims. | Simple |
| Team | Admin | Add people, choose a role, reset a PIN, remove access. | Simple |
| POS connection | Admin | Link or upload, last update, errors and how to fix them. | Simple |
| Settings | Admin | Target margins, price endings, approval limits, alerts and language. | Simple |

### What the hive mind does in the MVP

| It connects | The owner sees |
| --- | --- |
| Invoice + delivery count | “Billed 10 cases, received 9. Credit request drafted.” |
| Invoice + register price | “Cost went up on 12 items. Nine shelf prices have not changed.” |
| Invoice + agreed price, or last cost if none is saved | “This vendor charged $1.10 more than agreed on 3 items.” |
| Delivery + sales | “Yogurt arrived Tuesday and none has sold. Check the shelf.” |
| Expiration date + sales speed | “20 left, selling 2 a day, expires Friday.” |
| Last count + deliveries − sales − waste | “About 14 left, medium confidence.” |
| Stock estimate + sales speed | “Milk may run out Friday. Count it to be sure.” |
| Credit + time | “Three credits worth $146 are more than 14 days old.” |

The figures above are examples, not real store data.

### Rules for the AI

- **AI reads and writes.** It reads invoices, suggests item matches, drafts vendor messages and words the morning briefing.
- **Ordinary code does the math.** Costs, margins, shortages and stock never come from the AI’s own estimate.
- **The owner sets the limits.** Ordinary code enforces them, so the AI cannot talk its way past one. Anything outside a limit waits for approval.
- **Every number is traceable.** Tapping it opens the invoice photo, count or sale behind it.
- **Unknown stays unknown.** Stock is hidden until someone counts the item once.

### Talking to the AI manager

The MVP version answers questions about what has happened in the store, such as “What did we sell most this week?” or “Which vendor owes me money?”

- Every answer links to the records it used.
- It says “I don’t have that data” instead of guessing.
- It can draft a claim or start a count, but approval still happens on the normal screen.
- It follows roles. A team member cannot get costs or profit by asking.

### Alerts that do not overwhelm

| Kind | Example | When it reaches someone |
| --- | --- | --- |
| Now | A delivery is short and the driver is still there | Right away, to the person receiving it |
| Today | Cost increase, item expiring, low stock | In the morning briefing, seven cards at most |
| Weekly | Small price differences, slow sellers | In the weekly report |

- Dismissing a card asks for a one-tap reason: wrong, not important, or already handled.
- After three “not important” answers, that kind of alert moves to the weekly report.
- Quiet hours are set per person.

### First-day setup

1. **Load:** import the item list and past sales, or link Clover.
2. **Focus:** pick the 50 best-selling items automatically. The rest stay in the system but need no work.
3. **Photograph:** add the last two weeks of invoices to learn vendors, costs and case sizes.
4. **Match:** confirm the uncertain matches, most valuable items first.
5. **Count:** count 10 items a day, so the first 50 are done within five days.

The owner sees a progress bar, and delivery checks work from the first day, before setup is finished.

### Sending claims and getting answers

- **Email:** the app sends the approved claim with photos. Replies return to that claim automatically.
- **Text:** the app opens a ready message on the owner’s phone. The owner records the answer.
- **On paper:** the app shows a summary the driver can sign or photograph.
- **Closing:** a claim is paid only when someone matches it to a credit or a lower bill.

### Quick sign-in for staff

Each store can use a shared device, staff phones or both. It is the same web app with two sign-in modes.

|  | Shared store device | Staff member’s own phone |
| --- | --- | --- |
| Setup | Admin registers the device once | Staff member opens an invite link |
| Sign-in | Tap a name, enter a PIN | Own login that stays signed in |
| Sign-out | Automatic after a few idle minutes | Admin can end access from the Team tab |
| Alerts | Shown on the device | Only during the working hours set in the Team tab |
| Photos | Stay in the app | Stay in the app and are not saved to the phone’s gallery |

- Personal phones are optional for staff. Every task can also be done on a shared device.
- The app does not track location or read anything else on a personal phone.
- Costs and profit never appear on a shared device, even for a manager, without their own login.
- If two people open the same delivery, the second sees who is already counting it and can join.

### Connecting to the register

1. **File import comes first.** The owner uploads an item list and a sales-by-item report. This covers registers that can export those two files.
2. **Clover is the first direct connection.** It offers [developer access to orders, items and inventory](https://docs.clover.com/dev/docs/home), with an approval process before launch.
3. **Invoice-only mode is the fallback.** Delivery checks and credits still work. Stock and sales alerts are switched off and labeled.

The MVP only reads from the register. Approved price changes come out as a list or file for the owner to enter.

### Checking that sales data can be trusted

Some cashiers ring items under a general button such as “Grocery $4.99.” Those sales cannot lower the stock of a specific item.

- At setup, the app measures how much of each department’s sales have no item attached.
- Below 10%, stock estimates run normally. This limit is a starting guess to adjust with real stores.
- Above it, the app marks that department unreliable and turns off its stock and low-stock alerts.
- The Dashboard suggests fixes, such as missing barcodes to add to the register.
- Delivery checks, credits and cost alerts keep working because they do not depend on item sales.

### Harder items

| Item | In the MVP |
| --- | --- |
| Bottle deposits | Kept separate from product cost, with returned empties recorded as expected credit |
| Sale prices | Read from the register when available, so a planned sale does not trigger a margin alert |
| Multi-packs and singles | One link between the case, the pack and the single unit |
| Produce and meat | Delivery weight and cost are checked; no unit stock is shown |
| Deli and prepared food | Sales totals only; ingredient tracking comes in stage 3 |

### Problems it must handle

| Problem | What the app does |
| --- | --- |
| Blurry or handwritten invoice | Asks for a new photo, then lets staff type the lines. |
| Invoice lines do not add up to the total | Accepts nothing automatically and highlights the suspect lines. |
| No signal at the back door | Saves the delivery on the phone and uploads it later. |
| Case or single unit unclear | Asks once, then remembers the answer for that vendor item. |
| Item not recognized | Holds it in Review and leaves it out of alerts until matched. |
| Same sales file uploaded twice | Detects the repeat and counts it once. |
| Register connection breaks | Shows the last update time and pauses sales and stock alerts. |
| Stock numbers disagree | Trusts the latest physical count and asks for a recount. |
| Vendor denies a claim | Records the reason and keeps the proof. |

### Left out of the MVP

Price changes sent to the register, automatic ordering, demand forecasting, staff scheduling, loyalty, online orders and sharing between stores.

### Build order

1. **Real files:** collect item lists, sales reports and invoices from at least three stores. Done when we know which fields actually exist.
2. **Foundation:** accounts, stores, roles, PIN sign-in and separated store data. Done when one store cannot see another’s records.
3. **Deliveries:** photo capture, typed invoice lines, counting and offline saving. Done when a delivery goes from photo to finished without a signal.
4. **Credits:** claims, replies, vendor credits and status. Sending from the app comes later. Done when a shortage can be followed through to paid.
5. **AI invoice reading and Review:** invoice reading, totals check, item matching and case sizes. Done when 20 real invoices go through start to finish, and a corrected match is remembered on the next invoice.
6. **POS data:** file import first, then Clover, with the unitemized-sales check. Done when a day of sales matches the register’s own report.
7. **Inventory:** counts, waste log and stock estimates. Done when estimates for 20 items are compared with a recount.
8. **AI manager:** the connections above, Dashboard, alerts and Ask. Done when every alert and answer opens its proof.
9. **Simple tabs:** Sales, Products, Reporting and Team. Done when each role sees only what it should.
10. **Control panel:** the tools listed below. Done when a broken connection is noticed before the store calls.

Steps 2 to 5 can start with sample invoices while the real files are being collected.

### Our own control panel

The team running the product needs its own view across stores:

- Connections that failed or stopped updating
- Invoice lines the AI read wrong, by vendor
- AI cost per store
- Stores that stopped checking deliveries
- Support access that a store must allow and that is logged

### Ready for a real store when

- [ ] Real files from at least three stores load correctly
- [ ] A receiver can check a 20-line delivery in under five minutes
- [ ] A new employee can check a delivery without training
- [ ] At least 90% of printed invoice lines are read correctly before fixes
- [ ] No claim goes out without approval unless it fits a limit the owner turned on
- [ ] A team member cannot reach costs or profit, including through Ask
- [ ] Departments with too many unitemized sales show no stock estimates
- [ ] A lost connection never loses a delivery
- [ ] Yesterday’s sales match the register report
- [ ] Store data is backed up and a restore has been tested
- [ ] Someone independent has reviewed security

Test every staff task on both a shared Android device and a personal iPhone.

## Full product plan

The finished product is the operating brain for an independent store. It adds to the MVP in three stages and still never replaces the register.

### Build stages after the MVP

| Stage | What gets added | Move on when |
| --- | --- | --- |
| 2. Connected store | More registers, approved price changes sent back, shelf-tag files, vendor scorecards, multiple stores per owner | Most stores update automatically, without file uploads |
| 3. Full operations | Reorder suggestions, waste and fresh departments, seasonal planning, staff tasks, planning and what-if questions for the AI manager, bookkeeping export | Stock estimates hold up against physical counts |
| 4. Store network | Opt-in insights shared across stores | About 25 stores in one area opt in and a lawyer has reviewed the design |

### Complete feature map

| Area | MVP | Finished product |
| --- | --- | --- |
| Sales | Import and daily totals | Live sales, trends, slow sellers, unusual voids and refunds for the owner only |
| Inventory | Estimates for counted items | Whole-store stock, guided counts, transfers between an owner’s stores |
| Deliveries | Check-in, shortages, damage | Expected deliveries, driver and vendor history, temperature notes |
| Vendor credits | Draft, send, track | Automatic matching to credit memos and follow-up reminders |
| Pricing | Cost alerts and suggested prices | Approved changes sent to the register, sale prices, shelf tags |
| Ordering | None | Suggested orders built from stock, sales and delivery days |
| Expiration and waste | Dates, reminders and a simple waste log | Markdown suggestions, waste reasons, meat, deli and produce tracking |
| Management | Roles and approvals | Tasks, checklists, several stores in one view |
| Assistant | Morning briefing and basic questions | Questions in plain language, such as “Why was profit down last week?” |
| Languages | English plus one other | Any language staff and owners need |

Scheduling, payroll, loyalty, online orders and accounting should connect to other products rather than be built here. Payments and register hardware stay out for good.

### The store network

Stores that opt in contribute delivery experience, not business secrets.

| Shared, in pooled form | Never shared |
| --- | --- |
| How often a vendor delivers short or late | Shelf prices |
| How long vendors take to pay credits | Costs paid to vendors |
| New products that several stores now carry | Margins or profit |
| Seasonal demand as percentages | Any single store’s results |

- **Minimum group:** show nothing unless at least five stores contribute. This is a starting design choice, not a legal safe line.
- **Delay:** use data at least three months old and cover a wide area.
- **Consent:** sharing is off by default, and a store can leave at any time.
- **Source rule:** pool only what the store enters or photographs, not data pulled from a register.
- **Legal review:** competitor data can create antitrust problems even without prices. Get advice before building this stage.

### Register connections in order

| Order | Register | Plan |
| --- | --- | --- |
| 1 | Any, by file | MVP |
| 2 | Clover | MVP |
| 3 | Square | After written clarification. Its terms bar using its data [to train or enhance AI](https://squareup.com/us/en/legal/general/developers). |
| 4 | NRS | Automate its exported files. No public connection was found. |
| 5 | IT Retail | Ask which item, cost and sales data its connection provides. |
| 6 | Gilbarco and Verifone | Small read-only program on the store’s office computer. |
| 7 | ECRS, LOC, BRdata, NCR, Toast | Partnerships once there are enough stores to ask for one. |

The registers used by the first ten stores should override this order.

### How it is built

- **App:** one web app for phone and computer, installable on the home screen. A native app comes later only if scanning or offline use fails in stores.
- **Connectors:** one small adapter per register. Each turns that register’s data into the same standard format.
- **History:** every sale, delivery, count, cost and approval is kept as an event. Stock is calculated from that history, so mistakes can be corrected.
- **Rules engine:** ordinary code finds shortages, margin drops and expiring items.
- **AI layer:** reads photos, suggests matches and explains results. The AI provider can be swapped.
- **Network store:** a separate database, added in stage 4, that holds only pooled results.
- **Suggested tools:** TypeScript, Next.js, Postgres with row-level security, private photo storage and a background job queue.

### Main records

| Record | Connects to |
| --- | --- |
| Store | Staff, items, vendors, register connection |
| Item | Barcodes, item type, prices, costs, sales, expiration dates |
| Vendor item | Vendor, store item, case size, last cost, agreed price and its end date |
| Delivery | Invoice, counted lines, photos, receiver |
| Sale | Item or department, quantity, price, time |
| Count and waste | Item, quantity, person, reason |
| Problem | Delivery line, amount, proof |
| Credit | Problems, vendor messages, replies, payment |
| Insight | The records that caused it, suggested action, approval or dismissal reason |

Every record also stores where it came from and whether the owner agreed to share it. That keeps stage 4 possible without rebuilding.

### Security from the start

- Never store card numbers.
- Encrypt register logins and keep each store’s data separate.
- Give staff only the screens their role needs.
- Log who approved every claim and price.
- Let owners export or delete their data.

## Decisions before building

- [ ] Which three stores will share an item list, a sales report and two weeks of invoices?
- [ ] Which registers do those stores use?
- [ ] Which second language should the MVP support?
- [ ] Who will maintain the code after the first version?

The biggest unknown is whether real registers export usable item sales. The Deliveries, Review and Credits screens can be built with sample invoices while that is checked.
