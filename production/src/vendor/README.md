# Vendor Portal

Separate vendor login/join. Vendors own and run their portal;
Nexus governs and handles exceptions. Lean operation by design.

Modules to rebuild from the prototype, in order:

1. Join/Login — business info, documents, hours, payout, contract
   acceptance (7 sections, signer name, recorded acceptance),
   approval-status tracking
2. Today — bookings by slot, important sales/refund notifications kept,
   informational notices dismissible and auto-removed after 7 days, accept/decline,
   redeem by claim code/QR, customer messaging (numbers private)
3. Offers — full editor (title/category/photos/video, normal/deal/
   peak/off-peak/member prices, quantity, expiry, slots/capacity,
   branches, delivery, payment mode/token, terms/inclusions,
   redemption method, Plus flags), paused reasons with Fix buttons,
   publish/pause/resume/duplicate/delete; aligned media/price/stock cards
4. Orders — claim history, fulfilment status, cancellations, no-shows
5. Sales — revenue periods, trend charts, best sellers, plus Payouts
   (to be paid / held / paid / refunded + ledger) on the same page.
   No separate Money tab.
6. Business — profile/logo/cover, hours/holidays/closures, branches
   (laptop pin picker: search Balaju/area, click exact shop on map, or
   paste Google Maps link / Plus Code / coordinates; GPS still works),
   delivery settings, documents, contract copy
7. Customers — reviews/replies, satisfaction, repeat customers
8. Staff & API — owner/manager/staff/viewer logins, hashed API keys
   shown once, webhooks, integration requests
