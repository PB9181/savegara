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
5. Sales — today/week/month/quarter/year, peak vs off-peak, hourly
   heatmap, best day/hour, offer performance, AOV, conversion, repeat
   customers, forecast + off-peak recommendations. Real redemptions
   only, honest empty states at zero.
6. Money — held/released/paid, commission, settlement, statement CSV
7. Business — profile/logo/cover, hours/holidays/closures, branches,
   delivery settings, documents, contract copy
8. Customers — reviews/replies, satisfaction, repeat customers
9. Staff & API — owner/manager/staff/viewer logins, hashed API keys
   shown once, webhooks, integration requests
