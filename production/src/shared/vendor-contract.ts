// SaveGara vendor agreement — growth-first, no binding period.
// Full text: production/docs/VENDOR_AGREEMENT.md (draft for Nepal lawyer review).
// Bump CONTRACT_VERSION on any material change; existing vendors are then
// prompted to re-accept in the Vendor Portal before it applies to new deals.
export const CONTRACT_VERSION = "2.1-draft";
export const CONTRACT_KIND = "vendor_agreement";
export const CONTRACT_TITLE = "SaveGara Vendor Agreement (growth-first, no binding period)";

export const CONTRACT_SECTIONS = [
  "No binding period, no fee, no exclusivity — join free, leave any time, sell anywhere else too. Accepted claims must still be honoured if you leave.",
  "Truthful deals — genuine normal price, final price and extra charges clear, real quantity/slots/expiry, no fake discounts or fake reviews.",
  "Honour claims — a customer who claimed within your quantity/slot capacity is entitled to the deal as published; give a bill/receipt.",
  "Money without chasing — pay-at-venue deals have no commission and no invoice. Commission is taken only from token/prepay money that passes through SaveGara first, at the rate shown before you publish, released to you on redemption.",
  "Refunds & guarantee — cancellation/refund as published on the deal and under Nepal consumer/e-commerce law; if you dishonour a valid claim the customer is refunded under the Purchase Guarantee.",
  "Privacy — customer contact is shared only to fulfil their claim; no marketing use, no sharing, keep it secure (Individual Privacy Act 2075).",
  "Fair platform — SaveGara is an intermediary; your goods/service remain your responsibility. We may pause false/illegal/unsafe listings and must give reasons, except where customers are at immediate risk.",
  "Changes & law — material changes notified 14 days ahead with a new version; no binding period or exclusivity will be imposed without your express acceptance. Nepal law applies; electronic acceptance is recorded with version, hash, signer and date.",
] as const;

export const CONTRACT_SUMMARY_NP =
  "Saral bhasama: kunai fee chhaina, bandhan chhaina, jati bela pani chhodna sakinchha, aru thau ma pani bechna painchha. " +
  "Pay-at-venue deal ma commission chhaina; token/prepay SaveGara bata aayo bhane matra pahile dekhaieko commission katchha. " +
  "Sahi price halne, fake discount nahalne, claim gareko customer lai deal dine — yahi mukhya kaam ho. Yo draft ho, launch aghi wakil le herne chha.";

export const CONTRACT_DOWNLOADS = {
  onePagePdf: "/contracts/savegara-vendor-contract-one-page.pdf",
  summaryAndFullPdf: "/contracts/savegara-vendor-contract-summary-and-full.pdf",
} as const;


// Presentation only (not part of the hashed canonical contract text):
// five short reasons, shown once instead of repeated summary cards.
export const CONTRACT_WHY_US = [
  ["Join free", "No joining, listing or monthly fee in year 1."],
  ["Leave any time", "No binding period or lock-in — honour claims already accepted."],
  ["Sell anywhere", "No exclusivity: Facebook, Daraz and your own shop stay yours."],
  ["No commission chase", "Pay at venue means zero commission and no invoice."],
  ["Money protected", "Token/prepay passes through SaveGara first; your balance releases on redemption."],
] as const;

// One-page summary shown in the portal before signing (same content as the
// one-page PDF). The full agreement below controls if they ever differ.
export const CONTRACT_ONE_PAGE = {
  promises: [
    ["No fees", "No joining, listing or monthly fee in year 1."],
    ["No binding period", "Leave any time, free. Honour claims already accepted."],
    ["No exclusivity", "Sell on Facebook, Daraz and your own shop too."],
    ["No commission chase", "Pay-at-venue: zero commission. Token/prepay only, rate shown first."],
  ],
  saveGaraPromises: [
    "List your deals and pass claims to you in real time",
    "Enforce your quantity and slot capacity — no overbooking",
    "Hold token/prepay money and release it on redemption",
    "Give reasons before pausing a listing, except immediate customer risk",
    "Notify material changes 14 days ahead; never impose lock-in/exclusivity silently",
  ],
  vendorPromises: [
    "Truthful price, inclusions, quantity, slots and expiry — no fake discounts",
    "Honour every accepted claim as published; give a bill/receipt",
    "Keep listings current; pause promptly if sold out or closed",
    "Use customer contact only to fulfil their claim",
    "Follow Nepal consumer, e-commerce, tax and sector-licence law",
  ],
  money: [
    ["Pay at venue", "Customer pays you", "No commission, no invoice"],
    ["Token / prepay", "Customer pays SaveGara first", "Shown commission deducted; balance released on redemption"],
    ["Dishonoured claim", "Customer refunded (Purchase Guarantee)", "Deducted from held money, or invoiced with evidence"],
  ],
} as const;

// Full agreement in portal-readable form (14 clauses; full legal draft:
// production/docs/VENDOR_AGREEMENT.md). Draft for Nepal lawyer review.
export const CONTRACT_FULL_CLAUSES = [
  ["1. Who is who", "SaveGara is an intermediary platform listing your deals and passing claims to you. The contract for the goods/service is between you and the customer; quality, safety, delivery and sector licences remain your responsibility. The signer confirms authority to bind the business, which is legally registered in Nepal or will provide registration/PAN when required."],
  ["2. No binding period — leave any time", "No minimum term or lock-in. Leave any time free by pausing/deleting offers and notifying SaveGara; honour unexpired accepted claims (or refund) and receive money already released. SaveGara may suspend only for real reasons (fraud, fake deals/reviews, repeated dishonour, illegal/unsafe listings, data misuse, legal order), normally with reasons and a chance to fix first."],
  ["3. No exclusivity, no pressure", "List the same deals anywhere at any price. No minimum deals, sales target or required discount. You set prices, quantity, slots and expiry. Optional paid promotion is always optional, priced before purchase, and disclosed to customers."],
  ["4. Truthful listings", "State inclusions/exclusions, genuine normal price, final deal price incl. applicable taxes, extra charges, quantity, branch/area, slots/capacity, expiry, cancellation and redemption method. No fake discounts, hidden compulsory charges, bait-and-switch, fake reviews or misleading photos. Nothing illegal, unsafe, expired or counterfeit; health/dental/education listings must not promise cures, guaranteed results or admission. Keep listings current and give bills/receipts."],
  ["5. Honour accepted claims", "A customer claiming within your quantity/slot capacity is entitled to the deal as published. Redeem their code or follow your chosen delivery flow. No extra compulsory payment or lesser substitute without free agreement. If you genuinely cannot fulfil, inform customer and SaveGara early and refund/rebook."],
  ["6. Money — no chasing", "Pay at venue: customer pays you, SaveGara charges no commission and sends no invoice. Token/full prepay: customer pays SaveGara first; only the commission rate shown before publishing is deducted, balance held and released on redemption, split shown in portal. Rate changes never apply backwards. Payouts to your bank/wallet on the published cycle after redemption; each party pays its own taxes, tax deducted at source only where Nepal law requires. Until gateways are live, prepaid payment may be verified manually by transaction ID."],
  ["7. Refunds, cancellation, guarantee", "Follow deal terms and Nepal consumer/e-commerce law, whichever protects the customer more; legal return/refund rights are not removed. If you dishonour a valid claim, cancel on the customer or materially misdescribe a deal, the customer is refunded under the Purchase Guarantee and that amount is deducted from held money or invoiced with evidence. No-show/late-cancellation forfeiture only as stated before claim."],
  ["8. Delivery (only if offered)", "Delivery is optional, arranged by you with existing riders/partners unless SaveGara later offers a connected service you choose. Fees are estimates until rider confirms; state areas, prep time and free-delivery thresholds truthfully. You are responsible for packing, quality and handover."],
  ["9. Customers, reviews, complaints", "Treat SaveGara customers no worse than walk-ins for the same deal. Reviews must be genuine — no buying, faking, coercion or retaliation. Respond to claim messages within 2 working days and cooperate with grievance investigation; SaveGara responds within the period Nepal e-commerce law requires (currently 15 days)."],
  ["10. Data and privacy", "Customer name/mobile/claim details are shared only to fulfil that claim — no marketing lists, selling/sharing or unrelated contact without separate consent. Keep passwords, API keys and customer data secure and report suspected breach promptly. Handle personal information consistently with the Constitution of Nepal and Individual Privacy Act 2075."],
  ["11. Photos, brand, IP", "You keep ownership of your content and license SaveGara free, non-exclusively, to display it on the platform and in marketing of your deals while listed. Upload only content you may use. Do not present yourself as SaveGara or collect money in our name outside platform flows."],
  ["12. Platform duties and limits", "SaveGara displays business/deal/complaint information as Nepal e-commerce law requires, keeps transaction records, facilitates lawful returns/refunds and does not unfairly discriminate among similar sellers except disclosed promotion. Platform is provided as-is while growing; no guarantee of uninterrupted service or sales. Neither party is liable for indirect loss; nothing limits fraud, wilful misconduct, customer amounts owed, or liability Nepal law does not allow to be limited."],
  ["13. Changes", "Material changes (fees, commission model, binding period, exclusivity, data use) are notified at least 14 days ahead with a new version. If you disagree, leave free before they apply; accepted claims stay on old terms. No binding period or exclusivity for existing vendors without express acceptance."],
  ["14. Notices, disputes, law, e-signing", "Notices via portal and account email/mobile. Disputes: good-faith talk 15 days, then mediation or competent Nepal courts/authorities; Nepal law governs and consumer forums remain open. Electronic acceptance (ticking sections + signer name) is intended as a valid electronic record/signature under the Electronic Transactions Act 2063; version, text hash, signer, date and device/session are recorded. English text controls; Roman Nepali summary is a plain-language help."],
] as const;

// Canonical text hashed into contract_acceptances.content_hash.
export const CONTRACT_CANONICAL_TEXT = [
  CONTRACT_TITLE,
  `Version ${CONTRACT_VERSION}`,
  ...CONTRACT_SECTIONS,
  CONTRACT_SUMMARY_NP,
  ...CONTRACT_ONE_PAGE.promises.map(([a,b]) => `${a}: ${b}`),
  ...CONTRACT_FULL_CLAUSES.map(([a,b]) => `${a} — ${b}`),
  "Full agreement: production/docs/VENDOR_AGREEMENT.md",
].join("\n");
