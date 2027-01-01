const SITE = "https://restockwire.com";
export const ORG_ID = `${SITE}/#organization`;
export const WEBSITE_ID = `${SITE}/#website`;
export const SITE_DESCRIPTION = "RestockWire tracks PS5 consoles and Pokémon TCG stock, offers and restock history at US retailers. Members can set price limits and receive phone push and email alerts.";
export const SITE_FEATURES = [
  "Public Pokémon TCG and PS5 stock and price history",
  "Price filters and retailer selection for each watch list",
  "Phone push and email alerts",
];

export const siteLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization", "@id": ORG_ID, name: "RestockWire", url: SITE, logo: `${SITE}/icon.svg`,
      description: SITE_DESCRIPTION,
      knowsAbout: ["Pokémon TCG stock in the US", "Pokémon restock alerts", "Pokémon card retail prices", "US PS5 stock and price history", "PS5 pickup and warehouse alerts", "RTX 5090, RTX 5080 and RTX 5070 stock in the US", "Graphics card restock alerts", "Costco gold bar stock and prices in the US", "Costco gold restock alerts"],
    },
    { "@type": "WebSite", "@id": WEBSITE_ID, name: "RestockWire", url: SITE, description: SITE_DESCRIPTION, publisher: { "@id": ORG_ID } },
  ],
};
