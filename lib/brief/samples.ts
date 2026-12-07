export const SAMPLES = {
  bakery: {
    label: 'Bakery',
    client: 'Crumb & Co.',
    text: `Hi! I run Crumb & Co., a small family bakery in Portland. We need a modern, simple website that shows our menu and lets customers place pre-orders for cakes. Something clean that really pops.

We'd love online ordering with local pickup, and maybe a gallery of our cakes. We have a logo already, and I'll send over some photos. Not sure who writes the text.

It needs to be mobile friendly since most people find us on Instagram. We want it live ASAP — ideally before the holiday season. Budget is tight, so something affordable please.

My business partner Dana will need to approve the final design.`,
  },
  ecommerce: {
    label: 'E-commerce',
    client: 'Northwind Supply',
    text: `We're launching Northwind Supply, an online store for handmade ceramics, built on Shopify. Need about 40 product pages plus Home, About, FAQ and Contact.

Must have cart, checkout with Stripe and Apple Pay, discount codes, and customer accounts. Shipping to US and Canada only. We'd like reviews on product pages, a newsletter signup, search & filters, etc.

Our photographer will shoot all product photos by March 3; we'll write product descriptions ourselves. Design should feel premium and minimal, like Aesop. Budget is $12k. Launch date is April 15 for our spring collection.

You'll handle hosting setup and domain. We need 2 rounds of revisions. After launch we'd like a monthly maintenance retainer. Success = 3% conversion rate in the first 90 days.`,
  },
} as const

export type SampleKey = keyof typeof SAMPLES
