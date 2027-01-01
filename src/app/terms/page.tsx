import type { Metadata } from "next";
import { Page } from "@/components/site/Page";
import { planSummary } from "@/lib/pokemon/catalog";
export const metadata: Metadata = { title: "Terms of Service", description: "The rules for using RestockWire: retailer stock data, alerts on monthly paid plans, acceptable use, and the limits of what any alert can promise.", alternates: { canonical: "/terms" } };
export default function Terms() {
  return (
    <Page title="Terms of Service" lead="Last updated December 26, 2026.">
      <h2>What RestockWire does</h2>
      <p>RestockWire tracks PS5 consoles and Pokémon TCG offers from US retailers. Existing iPhone members keep their Apple Store pickup alerts. We do not sell or reserve products or guarantee a purchase.</p>
      <h2>Plans and billing</h2>
      <p>Public stock pages are free. Existing iPhone subscriptions continue on their current terms. The iPhone plans are Plus at US$5 a month for 10 alerts, Pro at US$10 for 20 and Max at US$20 for 50. Stripe bills in advance and the plan renews monthly until you cancel. Cancel anytime; alerts run to the end of the paid month, then stop. Moving up starts at once and bills only the days left in the month; moving down starts at your next renewal, and the rest of the current month is not refunded or credited. Refunds follow the <a href="/refunds">Refund Policy</a>. Prices may change with 30 days&apos; notice.</p>
      <p>Pokémon TCG online alerts have a separate monthly subscription in USD. {planSummary} Each product includes all its monitored US retailers. The same renewal, upgrade, cancellation and refund rules apply. Online checkout, pricing and delivery eligibility are determined by the retailer. We send browser notifications and cannot guarantee that an offer will still be available.</p>
      <p>PS5 is a separate subscription. Standard costs US$5 per month for online alerts. Plus costs US$8 per month and adds up to three eligible local stores. Both renew monthly until canceled in <a href="/account/ps5">My PS5 alerts</a>. The same billing and refund rules apply. Store and model coverage varies. A warehouse stock alert can arrive without a price. Verify stock and price with the store before traveling.</p>
      <p>Graphics card alerts are a separate subscription. Standard costs US$5 per month for online alerts on the RTX 5090, RTX 5080 and RTX 5070. It renews monthly until canceled in <a href="/account/gpu">My graphics card alerts</a>. The same billing and refund rules apply. Retailer and listing coverage varies. Verify stock and price with the retailer before you buy.</p>
      <p>Costco gold alerts are a separate subscription. Standard costs US$10 per month for online alerts on the gold bars and gold coins Costco sells. It renews monthly until canceled in <a href="/account/gold">My gold alerts</a>. The same billing and refund rules apply. RestockWire doesn’t sell gold and gives no investment advice. Verify stock, price and purchase terms with Costco before you buy.</p>
      <h2>Your account</h2>
      <p>You sign in with a one-time code sent to your e-mail. Keep that mailbox secure; what happens under your account is your responsibility.</p>
      <h2>Fair use</h2>
      <p>For personal, non-commercial use. No scraping, no reselling alerts, no automated accounts.</p>
      <h2>Accuracy</h2>
      <p>Stock data comes from Apple and participating retailer pages and can be late, wrong or withdrawn. The service is provided &ldquo;as is&rdquo;, without warranties. Our liability is capped at the fees you paid in the last 3 months.</p>
      <h2>Changes and ending</h2>
      <p>We may change these terms or end the service; material changes are announced by e-mail. Accounts that break these terms may be suspended.</p>
      <h2>Questions</h2>
      <p><a href="mailto:contact@restockwire.com">contact@restockwire.com</a></p>
    </Page>
  );
}
