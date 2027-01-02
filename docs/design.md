# AisleHive design guide: Fresh Pine

This guide describes the approved look and the rules for new screens. It replaces the earlier version. Colors and sizes live as named values in `app/globals.css`, and must match this guide.

The owner's mockups show the feel. Where a mockup and this guide differ, follow this guide. Where this guide and `docs/plan.md` disagree about what a feature does, the plan wins.

## Character

AisleHive should feel like a sharp, calm, trustworthy store manager in your pocket. It is not a spreadsheet, a generic admin dashboard or a chatbot.

Four things make it recognizable without a logo:

1. The **notched card** with a lime arrow that opens the proof.
2. The soft **mint-to-cream wash** behind the top of every screen.
3. The **floating bar** where only the current tab opens into a labeled pill.
4. **Chunky** progress bars and big numbers.

Use real grocery wording, never placeholder text.

**Never use:** sparkle icons, glowing orbs, robots, bee or honeycomb art, glass effects, purple as a main or accent color, stock photos of people or vegetables, profile photos, rows of identical outlined white cards, or charts that answer no question. The violet Promised badge is the one small use of violet.

## Colors

| Use | Name in the code | Light | Dark |
| --- | --- | --- | --- |
| Page background | `--page` | #F6F8F7 | #0B1210 |
| White surface: bar, finished rows, white buttons | `--card` | #FFFFFF | #141D1A |
| Hairline around white rows | `--line` | #DDE5E1 | #26332F |
| Main text | `--ink` | #0F1F1C | #F3F7F5 |
| Quiet text | `--soft` | #52645F | #9BB0A9 |
| Input border | `--control` | #7D8C86 | #71827B |
| Deep Pine card | `--hero` | #0F2922 | #15332A |
| Glow in the card's top right | `--hero-glow` | #1A4538 | #1D4538 |
| Deep Pine card border | `--hero-line` | none | #2B5E4E |
| Quiet text on Deep Pine | `--on-pine-soft` | #B7C9C2 | #B7C9C2 |
| Main button outside a pine card | `--strong` | #0F2922, white text | #7CE0B5, #0F2922 text |
| White pill button on cream or mint | `--soft-button` | #FFFFFF | #23302B |
| Fresh Mint, main button on pine | `--mint` | #7CE0B5 | #7CE0B5 |
| Bright Lime | `--lime` | #C8F542 | #C8F542 |
| Warm Cream card | `--amber` | #FAF3E3 | #241E12 |
| Soft Mint card | `--mint-soft` | #E6F4ED | #13231E |
| Error card | `--error` | #FDEEE9 | #2E1814 |
| Error icon and text | `--red` | #B93815 | #FFB09F |
| Denied badge | `--red-badge`, `--red-ink` | #FBDCD2, #8A2A10 text | #55231A, #FFC9BB text |
| Needs approval badge | `--approval-badge` | #FFD88A, #5C3A00 text | same |
| Offline banner and waiting badge | `--offline` | #F4A261, #0F2922 text | same |
| Focus outline | `--focus` | #1F7A57 | #7CE0B5 |

**Header wash**

- Light: `linear-gradient(135deg, #E4F2EA 0%, #FAF2E1 100%)`, fading into the page background.
- Dark: `radial-gradient(circle at 85% 0%, #272B1F 0%, #0F1E19 55%, #0B1210 100%)`.

**Rules**

- Text and icons on Fresh Mint, Bright Lime and the offline orange are always #0F2922. Never use mint or lime as text on a light background. They are too pale to read.
- Bright Lime appears only on proof arrows, today's bar in the sales chart, the tip of a progress bar and the check on a selected name. Never use it for a normal button.
- Cream, mint and error cards have no border. White rows on the page keep the hairline, because white barely shows against the background.
- A check mark is #0F2922 inside a Fresh Mint circle, so it can be seen.
- On a pine card, focus outlines are Fresh Mint.
- The Draft, Sent, Promised and Paid badge colors stay as they are in the code.
- Always use the named colors, so dark mode keeps working. Dark mode exists only in the sample screens for now.

## Type

| Use | Font | Size and line height |
| --- | --- | --- |
| Screen title | Plus Jakarta Sans, bold | 28/34px, 32px on laptops |
| Delivery count | Plus Jakarta Sans, bold | 56/60px |
| Metric | Plus Jakarta Sans, bold | 24 to 28px |
| Approval card sentence | Plus Jakarta Sans, semibold | 18/24px |
| Text and rows | Inter, regular or medium | 15/21px |
| Buttons | Inter, semibold | 15/20px |
| Details | Inter | 13px |
| Capital-letter badges | Inter, semibold | 12/16px, +0.04em |

- Headings use slightly tight spacing (-0.02em).
- Inputs are 16px, so phones do not zoom in.
- All digits use `tabular-nums`, so numbers line up.
- Fonts are hosted inside the app.

## Shape and size

| Part | Size |
| --- | --- |
| Pine and notched cards | 24px corners |
| Cream, mint, error and metric cards | 20px corners |
| Rows, name tiles, photos and inputs | 16px corners |
| Proof chips | 10px corners |
| Buttons, filters, badges, progress bars and the bottom bar | Fully rounded |
| Main and secondary buttons | At least 48px tall |
| Plus and minus when counting | At least 56px circles |
| PIN keys | At least 56px tall |
| Phone page margin | 16px |
| Gap between cards | 12px |
| Space inside cards | 18 to 20px |

- Everything sits on a 4px grid.
- Buttons fill the width on phones. On laptops they fit their text, at least 160px wide. Small buttons inside Team and Settings rows stay small. Sign in fills its column.
- Leave space at the bottom of phone screens so the bar never covers content.

## Signature parts

### Notched card

- The top right corner has a 52px curved notch. A 40px lime circle with an up-right arrow sits in it. Its tap area is at least 48px.
- The arrow opens the proof behind the card: the invoice photo, delivery photo, count, sale or claim history.
- **Use the notch only when a real record exists and this person may open it.** Otherwise the card has a normal corner. Never draw a dead arrow.
- The arrow has a spoken name, such as "Open proof for bread shortage".
- The shape must work at any card height and with long text. Text never runs under the arrow, and the arrow's focus outline is never cut off.

### Floating bar (phones)

- A 60px white pill floating above the bottom edge.
- Only the current tab opens into a dark pill with an icon and a label. The others show icons only.
- Every icon has its tab name for screen readers, and a tap area of at least 48px.
- It is hidden on sign-in and while counting a delivery.

### Progress bar

- 14 to 16px tall, filled from Fresh Mint to Bright Lime.
- The numbers are always written next to it, such as "7 of 20 counted". The bar never stands alone.
- A thin `--control` edge around the bar and its filled part keeps the pale colors visible.
- Use it only when it measures something real. "Open credits" has no bar unless it is labeled, such as "$42 recovered of $94.80 claimed".

### Seven-day sales chart

- Seven thick rounded bars. The six days before are Fresh Mint.
- **Today is always the last bar on the right.** Never show days that have not happened.
- Today is Deep Pine with a lime cap, or solid lime in dark mode.
- In the Sales tab, totals come from uploaded reports, so the last bar is the newest day with a report. It gets today's lime cap only when it is today.
- A day without a report is a low dashed outline that says "No report", never a zero.
- Each bar has the same thin `--control` edge.
- Tapping another day's bar shows its day and amount. Today's total is already the big number, so it isn't repeated. Screen readers get the same numbers as a list.

## Buttons

| Where | Main | Second |
| --- | --- | --- |
| On a pine card | Fresh Mint | White at 14%, no border, white text |
| On cream or mint | White pill | Plain text button |
| On an error card or the page | Deep Pine | White pill |

"Something's wrong" is see-through with a thin white border on a pine card.

## The AI manager's states

| State | Look | Example |
| --- | --- | --- |
| Needs approval | The one Deep Pine card, amber badge with a warning triangle, Approve and Edit | "Bread was 2 trays short. $9.80 claim ready." |
| Review | Warm Cream card, white button | "Cost went up on 4 items." |
| Suggested | Soft Mint card, white button | "Milk may run out Friday." |
| Handled for you | Open list on the page background with mint checks and thin dividers | "Filed 3 invoices" |

- One Deep Pine card per screen: the most important approval, or the thing being worked on, such as the item being counted or the most urgent low stock. Other approvals are compact rows.
- Show an auto-limit label only on claims the AI manager sent within a limit the owner set.
- There is no mascot, and no sparkle on or near Ask.

## Badges

| Badge | Color | Icon |
| --- | --- | --- |
| Needs approval | Amber | Warning triangle |
| Price review | Amber | Tag |
| Suggested | Teal | Lightbulb |
| Asked of you, Count first | Teal | Clipboard |
| Draft | Grey | Pencil |
| Sent | Blue | Paper plane |
| Promised | Violet | Clock |
| Approved | Teal | Check |
| Partly paid | Green | Half-filled circle |
| Paid | Green | Check |
| Denied | Red | X |
| Cancelled | Grey | X |
| Needs a check | Amber | Warning triangle |
| Delivery open | Grey | Clipboard |
| Delivery finished | Green | Check |
| Short, Damaged, Wrong item, Extra | Amber | Warning triangle |
| Found after finishing | Amber | Warning triangle |
| Driver's answer missing, shown to managers only | Amber | Warning triangle |
| Waiting to upload | Orange | Cloud with an arrow |

- Color is never the only sign of a status.
- Stock confidence uses signal bars **and** the word Low, Medium or High.

## Icons

Lucide line icons, 1.75px lines, 2px when active. Icons come with a text label, except the unselected tabs in the bar, the proof arrow, Back, the bell and send. Those need a name for screen readers.

## Proof

- A number opens its source only when a real record exists.
- Chips look tappable and open the invoice, count, claim or sale behind them.
- In Ask, "Verified · 3 sources" matches the number of links shown. An estimate or reason is labeled Suggested, never Verified.
- Totals come from the records, so every screen agrees.
- Open and recovered credits are always separate totals.

## Who sees what

The server decides this. Hiding something on screen is not enough.

- Anyone using a PIN sees no costs, margins, profit or claim amounts, including admins and managers. A claim amount gives away the unit cost.
- Daily sales totals stay hidden with a PIN for now. Selling prices show to admins, managers and accounting.
- To approve a claim, admins and managers use their own login. With a PIN, the Dashboard's approval card says only "Something needs your approval. Sign in with your own login to see it." It has no arrow and doesn't mention claims or amounts.
- Team members never receive any dollar amounts, including shelf prices, on screen or from the server. They see quantities only.
- **Invoice photos show costs.** Team members and anyone using a PIN never get an arrow, chip or thumbnail that opens one. The rules already built for who may open which photo do not change.
- Accounting sees credits but does not approve claims.
- Use the role names in the app: Admin, Manager, Accounting and Team member.

## Navigation

| Role | Phone tabs |
| --- | --- |
| Admin and manager | Dashboard, Deliveries, Inventory, Ask, More |
| Accounting | Dashboard, Ask, Invoices, Sales, Reporting |
| Team member | Dashboard, Deliveries, Inventory |

- From 1024px wide, a slim 220px sidebar replaces the bar. It has the word AisleHive, the store name and a dark pill on the current tab. It lists every tab the role can open, with admin tools in their own group and no More.
- The bar's More lists only tabs that are not already in it.
- Credits lives under Invoices. Its Back button returns to the previous screen.

## Screens

### Dashboard

- Greeting, one short line, one pine approval card, then cream and mint cards, then Sales and Open credits, then Handled for you.
- The number in "Three things need you today" matches the things shown.
- Laptops use a wide column beside a narrower one, about 60/40, with a small Ask box on the right. The Ask box waits until Ask is built.
- Seven things at most, and a line says how many more are waiting. Other claims to approve share one row under the pine card.
- Every card opens the delivery, claim or list behind it. One delivery or claim is named, and several are counted.
- The sales total is the newest day with a report. It says "Sales today" only when that day is today.
- "Handled for you" lists only what the app really did in the last week, such as filing an invoice photo with its delivery.
- A team member's pine card is the newest open delivery, with "Carry on". Start a delivery is below it.
- With a PIN, show delivery cards and the waiting approval, and say that sales and costs are hidden.
- It looks for news every minute, and when the person or the signal comes back.

### Count a delivery

- The vendor name, "7 of 20 counted" and the progress bar stay at the top.
- **One item is open at a time**, on the pine card. Finished items shrink to one row with a check.
- **People count in whatever order the boxes come off the truck.** Items still to count are listed below the open card, and tapping one opens it. With more than 8 items, show a search box.
- On laptops the counting card is as wide as the rest of the page.
- The count starts empty, showing a dash. Never fill in a number nobody counted.
- The main button is **All here** until the person changes the number. Then it says what will be saved, such as **Save 10 · 2 short**. After saving, the next item opens.
- A number entered but not saved is kept when the person opens another item, leaves the screen or is signed out.
- The next item cannot be saved for 0.4 seconds, so a double tap never counts two.
- After each item, show "Counted 12" with a **Change** button that reopens it. History is never deleted.
- The number can also be typed.
- Two people counting differently, adding an item that isn't on the invoice, problem photos, notes and dates all keep working.
- No prices, costs or dollar signs, and no invoice arrow on this card.

### Inventory

- Filters: All, Low stock, Count soon.
- One featured pine card for the most urgent item, then slim rows with name, estimate and confidence.
- Stock shows only for counted items. A delivered quantity is not stock.

### Credits

- One pine card for the oldest draft that needs approval, with Approve and "Check it first". Other claims are white rows with their status badge, and a second badge when the delivery changed.
- A claim's own page shows the steps Draft, Approved, Sent, Promised, Paid, with its proof and history.
- A draft over the managers' limit has an amber "Needs an admin" badge. Managers see the limit in place of Approve, and it is never their pine card. Admins approve it as usual.
- A claim's amount can't be edited. To fix one, a manager cancels the draft and makes a new one.
- Say "Mark as sent", never "Send". The app sends nothing to vendors yet.
- With a PIN, show no claims, amounts or number of claims. Admins and managers see only "Something needs your approval. Sign in with your own login to see it.", and only when something does.
- Credits saves nothing on the device. Without a signal, say so and keep what was typed.

### Settings

- "Claims managers can approve" says what the limit is now in a full sentence, then offers Any amount or Set a limit. Recent changes show who changed it and when.

### Sales

- Filters: Newest, 7 days, 28 days, Everything. Days are counted back from the newest report, not from today.
- The total card, top items, sales rung without an item, slow items, then daily totals. Every amount opens the report and row behind it.
- Say how many days have no report whenever a total is missing some.
- Slow items show only with at least 7 days of reports.
- With a PIN, show no sales at all, only "Sales totals are hidden with a PIN."

### Team

- One row for each person, with their role and how they sign in. Opening it shows their role, link, PIN and Remove access.
- Removing someone asks first, in an error card that says what stops and what is kept.
- An invite link is shown once, with Copy and the phone's Share. Say that the app doesn't send it.

### Shared device sign-in

- Two columns of name tiles with initials and name. Roles stay hidden until someone signs in. It must also work with 3 people or 15.
- After a name is picked, the PIN keys must fit on a small phone without scrolling. Shrink the list to the chosen person with a "Not you?" button.
- The caption gives the real auto-lock time from the code.

## Loading, empty, error and offline

| State | What it should do |
| --- | --- |
| Loading | Pale shapes in the same layout as the finished screen, including the notch. No spinner on top, and never a zero while loading. |
| Empty | Soft mint card, such as "All clear, Rosa.", or say why it is empty and offer the next step. |
| Error | Soft coral card. Say what went wrong and what is safe in plain words, name the right cause, keep what the person entered, and offer Try again. |
| Offline | Solid orange banner with an icon and "Offline · Saving to this device". Show how many deliveries are waiting, never what they are. |

Never say something is saved, uploaded or safe unless the code knows it is.

## Movement

- Buttons shrink to 97% for 100ms when pressed.
- A counted item folds away in 240ms.
- Proof slides up in 220ms.
- With reduced motion turned on, all of these happen at once, without movement.
- Movement never delays the next tap.

## Accessibility

- Text contrast is at least 4.5 to 1. Large text, input borders and icons that carry meaning are at least 3 to 1.
- Everything works with a keyboard and shows a clear focus outline.
- Screens work at 320px wide without sideways scrolling, and with the phone's text size at 200%.

## Checking a new screen

- [ ] Phone at 320px and 390px, and laptop
- [ ] Light, and dark in the samples
- [ ] Every role, with a PIN and with a personal login
- [ ] Nothing hidden behind the navigation
- [ ] Contrast and button sizes
- [ ] Long names, large numbers and long lists
- [ ] Loading, empty, error and offline
