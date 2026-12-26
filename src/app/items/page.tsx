import { Shell } from "@/components/shell";
import { pageData } from "@/lib/server";
import { readItems } from "@/lib/store-data";

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

export default async function Items() {
  const { me, data: items } = await pageData(readItems);
  return (
    <Shell me={me} current="/items">
      <div className="tight">
        <h1>Items</h1>
        <p className="muted">Stock is hidden until an item has been counted.</p>
      </div>
      <ul className="list">
        {items.map((item) => (
          <li key={item.id} className="row">
            <div>
              <strong>{item.name}</strong>
              <p className="muted small">{item.size}. Source: {item.source}</p>
            </div>
            <dl className="money num">
              {item.costCents != null && <div><dt>Cost</dt><dd>{money(item.costCents)}</dd></div>}
              <div><dt>Price</dt><dd>{money(item.priceCents)}</dd></div>
            </dl>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
