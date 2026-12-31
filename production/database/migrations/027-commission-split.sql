-- Commission split (027): SaveGara commission is a slice of the vendor's
-- agreed customer discount. Both percents are stored as basis points of
-- the normal price.
--
-- Example: agreed discount 25% (2500 bps), SaveGara commission 10%
-- (1000 bps), customer discount 15%. On normal price NPR 1,000 the
-- booking fee is NPR 100, the venue price is NPR 750, and the customer
-- total is NPR 850.
--
-- Additive only. Existing deals stay fee_model 'legacy' until a vendor
-- accepts the current agreed-discount / commission pair and a new
-- booking-fee deal is created. Existing claims keep their locked fee.
--
-- Run this file ONCE on live D1 before deploying the matching Worker.
-- Do NOT run 026-booking-fee.sql again. Live D1 already has the 026
-- booking-fee schema.

ALTER TABLE vendors ADD COLUMN agreed_discount_bps INTEGER;

ALTER TABLE deals ADD COLUMN agreed_discount_bps INTEGER;
ALTER TABLE deals ADD COLUMN fee_override INTEGER NOT NULL DEFAULT 0;

ALTER TABLE vendor_fee_agreements ADD COLUMN agreed_discount_bps INTEGER;
