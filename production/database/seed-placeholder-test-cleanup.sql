-- SaveGara PLACEHOLDER TEST CLEANUP — removes seed-placeholder-test.sql data.
-- Paste whole file in D1 Studio -> Run dropdown -> "Run all in sequence".
-- Deletes ONLY rows tied to test_vendor_% / test_deal_% (plus claims, payments,
-- reviews, notifications etc. created while testing those placeholders).
-- Real vendors/deals/customers are untouched. Safe to run twice.
-- WARNING: test claims/payments/invoices made against placeholder deals are
-- deleted too — that is the point. Do not run if you need that test evidence.

-- Children of test claims first.
DELETE FROM claim_deliveries WHERE claim_id IN
  (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM claim_messages WHERE claim_id IN
  (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM booking_events WHERE claim_id IN
  (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM guarantee_cases WHERE claim_id IN
  (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM support_ticket_messages WHERE ticket_id IN
  (SELECT id FROM support_tickets
    WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
       OR claim_id IN (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'));
DELETE FROM support_tickets
  WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
     OR claim_id IN (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM reviews WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
   OR deal_id LIKE 'test\_deal\_%' ESCAPE '\';
DELETE FROM booking_receipts WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
   OR claim_id IN (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM payments WHERE claim_id IN
  (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM payout_ledger WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
   OR claim_id IN (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM points_ledger WHERE entity_id LIKE 'test\_deal\_%' ESCAPE '\'
   OR entity_id IN (SELECT id FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM claims WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
   OR deal_id LIKE 'test\_deal\_%' ESCAPE '\';

-- Invoices / CRM / API / documents tied to test vendors.
DELETE FROM vendor_invoice_payments WHERE invoice_id IN
  (SELECT id FROM vendor_invoices WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM vendor_credit_notes WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM vendor_invoice_lines WHERE invoice_id IN
  (SELECT id FROM vendor_invoices WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM vendor_invoices WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM webhook_deliveries WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM webhooks WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM api_request_logs WHERE api_key_id IN
  (SELECT id FROM api_keys WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\');
DELETE FROM api_keys WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM vendor_documents WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM vendor_delivery_settings WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM vendor_crm WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM crm_notes WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM takeover_sessions WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM contract_acceptances WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM password_reset_tokens WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
   OR account_id LIKE 'test\_staff\_%' ESCAPE '\';
DELETE FROM email_verification_tokens WHERE account_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM sessions WHERE vendor_staff_id LIKE 'test\_staff\_%' ESCAPE '\';

-- Deals and everything hanging off them.
DELETE FROM saved_deals WHERE deal_id LIKE 'test\_deal\_%' ESCAPE '\';
DELETE FROM deal_reports WHERE deal_id LIKE 'test\_deal\_%' ESCAPE '\';
DELETE FROM deal_slots WHERE deal_id LIKE 'test\_deal\_%' ESCAPE '\';
DELETE FROM deal_categories WHERE deal_id LIKE 'test\_deal\_%' ESCAPE '\';
DELETE FROM notifications WHERE recipient_id LIKE 'test\_vendor\_%' ESCAPE '\'
   OR entity_id LIKE 'test\_deal\_%' ESCAPE '\'
   OR entity_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM activity_events WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
   OR entity_id LIKE 'test\_deal\_%' ESCAPE '\'
   OR entity_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM audit_log WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\'
   OR entity_id LIKE 'test\_deal\_%' ESCAPE '\'
   OR entity_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM deals WHERE id LIKE 'test\_deal\_%' ESCAPE '\'
   OR vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';

-- Vendor shell last (branches -> staff -> vendor).
DELETE FROM vendor_fee_agreements WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM vendor_branches WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM vendor_staff WHERE vendor_id LIKE 'test\_vendor\_%' ESCAPE '\';
DELETE FROM vendors WHERE id LIKE 'test\_vendor\_%' ESCAPE '\';

-- Check (optional, run separately): all three should be 0.
-- SELECT COUNT(*) FROM vendors WHERE id LIKE 'test_vendor_%';
-- SELECT COUNT(*) FROM deals WHERE id LIKE 'test_deal_%';
-- SELECT COUNT(*) FROM vendor_branches WHERE id LIKE 'test_branch_%';
