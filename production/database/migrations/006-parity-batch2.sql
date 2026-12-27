-- Parity batch 2: price proof evidence, vendor document metadata, payout masking.
-- Existing columns already cover multi-photo (deals.photo_keys_json), video
-- (deals.video_key stores an https video URL), opening hours/holidays and
-- payout method/details on vendors, and vendor_documents.
ALTER TABLE deals ADD COLUMN price_proof_source TEXT;
ALTER TABLE deals ADD COLUMN price_proof_evidence_url TEXT;
ALTER TABLE deals ADD COLUMN price_proof_note TEXT;
ALTER TABLE deals ADD COLUMN price_proof_by TEXT;
ALTER TABLE vendor_documents ADD COLUMN original_name TEXT;
ALTER TABLE vendor_documents ADD COLUMN content_type TEXT;
ALTER TABLE vendor_documents ADD COLUMN size_bytes INTEGER;
ALTER TABLE vendor_documents ADD COLUMN reviewed_at TEXT;
ALTER TABLE vendor_documents ADD COLUMN review_note TEXT;
ALTER TABLE vendors ADD COLUMN payout_account_name TEXT;
ALTER TABLE vendors ADD COLUMN payout_masked TEXT;
