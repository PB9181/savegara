// SaveGara vendor agreement — growth-first, no binding period.
// Full text: production/docs/VENDOR_AGREEMENT.md (draft for Nepal lawyer review).
// Bump CONTRACT_VERSION on any material change; existing vendors are then
// prompted to re-accept in the Vendor Portal before it applies to new deals.
export const CONTRACT_VERSION = "2.0-draft";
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

// Canonical text hashed into contract_acceptances.content_hash.
export const CONTRACT_CANONICAL_TEXT = [
  CONTRACT_TITLE,
  `Version ${CONTRACT_VERSION}`,
  ...CONTRACT_SECTIONS,
  CONTRACT_SUMMARY_NP,
  "Full agreement: production/docs/VENDOR_AGREEMENT.md",
].join("\n");
