# Website order follow-up (Trustbaazaar)
This is an owner-only live read-only order dashboard. The existing WordPress CRM Bridge remains active for new-order contact sync. This feature does not import orders into the CRM database, change order status, send WhatsApp messages, or mark a WooCommerce completed order as delivered.

## Deployment
1. Review `integrations/wordpress/website-order-followup.php`. Install as a disabled PHP snippet without the opening PHP tag and activate only after review. This adds WooCommerce → CRM Order Follow-up and a separate read-only key-authenticated endpoint. No schema migration.
2. In the new WordPress admin screen, generate a dedicated connection key (shown once; only SHA-256 hash stored). The key is revocable. No broad WooCommerce API key is required.
3. In the CRM Hostinger server environment (never NEXT_PUBLIC_ or source control), set `TBCRM_WOO_FOLLOWUP_TOKEN` to the generated key and `TBCRM_WOO_OWNER_EMAIL` to the verified CRM owner's login email. This is restricted to the exact owner email, confirmed auth user, owner's profile and account owner ID. Deploy.
4. Verify `/website-orders` is denied to signed-out users and non-owners, and the WordPress endpoint rejects a missing/incorrect key. Verify incoming orders and status from WooCommerce. Validate COD/pending distinction and actual shipment/delivery, and that no message was sent. Compare the live list with WooCommerce orders.
5. Revoke the key in WordPress or disable the snippet at any time; the dashboard will fail closed. Remove the private variables and revert the CRM change if necessary.

Only 25 orders per request; no card details, addresses, passwords, email, or full product payload. The dashboard uses exact account-scoped phone matching to link existing conversations, without a new outbound message. The CRM owner can open existing WooCommerce order records or contacts. Automatic message sends remain controlled by the existing CRM Bridge and require verified templates, consent and separate approval. Day-to-day reminders/marketing and onboarding sync are separate work.
