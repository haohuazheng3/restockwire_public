import type { Metadata } from "next";
import { Page } from "@/components/site/Page";
import { Stat, StatGrid } from "@/components/ui/Viz";
import { products, monitoredShops } from "@/lib/pokemon/catalog";
import { publicDelayNotice, fastChecks } from "@/lib/pokemon/guides";

export const metadata: Metadata = {
  title: "About RestockWire",
  description: "PS5 and Pokémon TCG stock checks. See what we track, how we confirm restocks and when we send alerts.",
  alternates: { canonical: "/about" },
};

export default function About() {
  return (
    <Page title="About RestockWire" lead="Browse stock for free. Choose a paid plan for alerts.">
      <h2>PS5 consoles</h2>
      <p>Compare <a href="/ps5">PS5 Slim Disc, Digital and Pro</a> across US retailers. Check <a href="/ps5/us/stores">nearby stores</a> or follow national offers. <a href="/ps5/pricing">PS5 alerts</a> have their own monthly plans.</p>
      <h2>Graphics cards</h2>
      <p>Follow <a href="/gpu">RTX 5090, RTX 5080 and RTX 5070</a> listings at Best Buy, Newegg, Amazon, Walmart, the ASUS Store and the Zotac Store. <a href="/gpu/pricing">Graphics card alerts</a> have their own monthly plan.</p>
      <h2>Costco gold</h2>
      <p>Follow the <a href="/gold">gold bars and gold coins</a> Costco sells online: stock, Costco’s price and the price per ounce. <a href="/gold/pricing">Gold alerts</a> have their own monthly plan.</p>
      <h2>Pokémon TCG</h2>
      <StatGrid cols={2}>
        <Stat value={monitoredShops.length} label="US retailers" />
        <Stat value={products.length} label="Pokémon products" tone="accent" />
      </StatGrid>
      <h2>How we check stock</h2>
      <p>Two matching checks confirm a restock. {publicDelayNotice}</p>
      <p>On paid plans, saved products are checked {fastChecks}. Costco items keep a fixed schedule, with or without subscribers.</p>
      <p className="text-sm">Actual intervals and delivery times vary. <a href="/pokemon/us/restock-history">Restock history →</a></p>
      <h2>Contact</h2>
      <p><a href="/contact">Send a message</a> or email <a href="mailto:contact@restockwire.com">contact@restockwire.com</a>. We reply within two business days.</p>
      <p className="text-xs text-ink-3">Independent of Sony, The Pokémon Company and the listed retailers.</p>
    </Page>
  );
}
