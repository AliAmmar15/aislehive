# AisleHive design guide: Fresh Pine

This guide describes the approved look and the rules for new screens. The colors and sizes match what is built in `app/globals.css`. If the two ever differ, ask the owner which is right.

Where this guide and `docs/plan.md` disagree about what a feature does, the plan wins.

## Character

AisleHive should feel like a sharp, trustworthy store manager in your pocket. It is not a spreadsheet, a generic admin dashboard or a chatbot.

Use color to show what needs attention, never as decoration. Use real grocery wording, never placeholder text.

**Never use:** sparkle icons, glowing orbs, robots, bee or honeycomb art, glass effects, purple-blue gradients, vegetable stock photos, profile photos, "AI active" dots or charts that answer no question.

## Colors

| Use | Name in the code | Light | Dark |
| --- | --- | --- | --- |
| Page background | `--page` | #F4F7F5 | #0B1210 |
| Card | `--card` | #FFFFFF | #141D1A |
| Main text | `--ink` | #0F2922 | #EEF5F1 |
| Quiet text | `--soft` | #475853 | #B0C0B9 |
| Card border | `--line` | #D8E0DC | #293732 |
| Input and outlined button border | `--control` | #7D8C86 | #71827B |
| Approval card | `--hero` | #0F2922 | #15332A |
| Main button | `--strong` | #0F2922 | #DFF3EA |
| Approve button | `--mint` | #7CE0B5 | #7CE0B5 |
| Review card | `--amber` | #FDF3E1 | #241E12 |
| Suggested card | `--mint-soft` | #E6F3EE | #13231E |
| Status teal | `--teal` | #0F766E | #17665D |
| Completed | `--done` | #16855B | #7CE0B5 |
| Error text | `--red` | #A5281B | #FFB09F |

- Text on the Approve button is always #0F2922.
- Always use the named colors, so dark mode keeps working.
- Dark mode exists only in the sample screens. The live app has no switch for it yet.

## Type

- **Headings:** Plus Jakarta Sans. Page titles are 28px bold with slightly tight spacing. Card titles are 17 to 19px.
- **Everything else:** Inter, 15px. Inputs are 16px, so phones do not zoom in.
- **Smallest text:** 12px for badge labels, 13px for details. The bottom bar may shrink to 11px on very narrow phones.
- **Numbers** line up in columns wherever they appear.
- Fonts are hosted inside the app.

## Shape and size

| Part | Size |
| --- | --- |
| Main cards | 22px corners |
| Rows, tiles, photos and inputs, except the Ask box | 16px corners |
| Ask box | 22px corners |
| Chips and claim status badges | 10px corners |
| Buttons, filters and AI state badges, except PIN keys and name buttons | Fully rounded |
| PIN keys and the name buttons on shared device sign-in | 16px corners |
| Any button or link that is a main target | At least 48px tall |
| PIN keys | 64px tall |
| Plus and minus buttons when counting a delivery | At least 56px |

- Buttons fill the width on phones. On laptops they fit their text, at least 160px wide. There are two exceptions:
  - Buttons inside Team and Settings rows, such as Set new PIN and Remove, stay small on every screen.
  - The Sign in button fills its column on every screen.
- Leave space at the bottom of phone screens so the navigation never covers content.

## Icons

Use Lucide line icons. A lightbulb means suggested and a clipboard means count. An icon always comes with a text label, except for the bell, the send button and similar controls, which need a name for screen readers.

## The AI manager's three states

| State | Look | Example |
| --- | --- | --- |
| Needs approval | Large Deep Pine card, warning triangle, mint Approve button | "Country White Bread was 2 trays short. $9.80 claim ready." |
| Review or suggested | Amber card for review, soft mint card for a suggestion | "Milk may run out Friday. Count it to be sure." |
| Handled for you | Quiet white rows with a check mark | "Filed 3 invoices" |

- Show only one large dark approval card at a time. Other approvals are compact.
- The dark card is only for approvals, never for low stock or low confidence.
- When nothing needs approval, say "You're all caught up" calmly.
- Show an auto-limit label only on claims the AI manager sent within a limit the owner set.

## Badges

| Badge | Color | Icon |
| --- | --- | --- |
| Needs approval | Dark brown with light orange text | Warning triangle |
| Price review | Amber | Tag |
| Suggested | Teal | Lightbulb |
| Asked of you, Count first | Teal | Clipboard |
| Draft | Grey | Pencil |
| Sent | Blue | Paper plane |
| Promised | Violet | Clock |
| Paid | Green | Check |
| Delivery open | Grey | Clipboard |
| Delivery finished | Green | Check |
| Short, Damaged, Wrong item, Extra | Amber | Warning triangle |
| Found after finishing | Amber | Warning triangle |
| Driver's answer missing, shown to managers only | Amber | Warning triangle |

- Claim badges look the same on every screen. Claims sit on white rows, not colored cards.
- Stock confidence uses signal bars and the words Low, Medium or High.
- Color is never the only sign of a status.

## Proof

- A number opens its source only when a real record exists. Never add a dead link.
- Chips look tappable and open the invoice, count, claim or sale behind them.
- In Ask, the number of sources matches the links shown.
- Totals come from the records, so every screen agrees.
- Open and recovered credits are always separate totals.

## Who sees what

The server decides this. Hiding something on screen is not enough.

- Anyone using a PIN sees no costs, margins, profit or claim amounts, including admins and managers. A claim amount gives away the unit cost.
- To approve a claim, admins and managers use their own login.
- Team members never receive any dollar amounts, including shelf prices, on screen or from the server. They see quantities only.
- Accounting sees credits but does not approve claims.
- Use the role names in the app: Admin, Manager, Accounting and Team member.

## Navigation

| Role | Phone tabs |
| --- | --- |
| Admin and manager | Dashboard, Deliveries, Inventory, Ask, More |
| Accounting | Dashboard, Ask, Invoices, Sales, Reporting |
| Team member | Dashboard, Deliveries, Inventory |

- The bottom bar floats and the current tab is a dark pill.
- More lists only the tabs that are not already in the bar.
- From 1024px wide, a sidebar replaces the bar. It lists every tab the role can open, with admin tools in their own group and no More.
- Credits lives under Invoices. Its Back button returns to the previous screen.
- During a delivery count, one main action fixed at the bottom may replace the bar.
- Sign-in screens have no navigation.

## Screen patterns

- **Header:** the store name in quiet text, then a bold title and one short line. On laptops, the store name appears only in the sidebar.
- **Dashboard:** the briefing comes first. On wide screens, handled items, open credits and Ask sit in a second column.
- **Inventory:** compact rows with name, estimate, confidence and last count. Tapping a row opens Quick count and Log waste. At most one urgent item is featured.
- **Stock:** shown only for counted items. A delivered quantity is not stock.
- **Ask:** the person's question in a dark bubble, the answer in a card with its sources.

## Loading, empty, error and offline

Built in Deliveries. Follow the same rules when each new screen is built.

| State | What it should do |
| --- | --- |
| Loading | Show grey shapes in the same layout as the finished screen. Never show a zero while loading. |
| Empty | Say why it is empty and offer the next step, such as "No deliveries yet. Receive one." |
| Error | Say what went wrong in plain words, keep what the person entered and offer Try again. |
| Offline | Show an orange banner with an icon and "Offline. Saving to this device." Show how many items are waiting to upload. |

## Accessibility

- Text contrast is at least 4.5 to 1. Large text, icons and input borders are at least 3 to 1.
- Everything works with a keyboard and shows a clear focus outline.
- Screens work at 320px wide without sideways scrolling.
- Respect the device's reduced-motion setting.

## Checking a new screen

- [ ] Phone and laptop, in light and dark
- [ ] Every role, with a PIN and with a personal login
- [ ] Nothing hidden behind the navigation
- [ ] Contrast and button sizes
- [ ] Long names and large numbers
- [ ] Loading, empty, error and offline states, once they are built
