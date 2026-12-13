# ZapUPI payment readiness

Payments stay disabled in the application and backend environment. Local automated tests use a temporary MongoDB deployment and a mocked provider.

## Hostinger and provider configuration

- Set the API public origin to `https://api.nazora.tech`. The application API base includes a separate `/api` suffix.
- Store the Zap key on Hostinger as `ZAPUPI_KEY`. Configure the intended gateway mode explicitly. Production refuses test-mode credentials and notifications for settlement.
- In the ZapUPI dashboard, verify the account is live-capable, the intended cashier can receive UPI payments, and the selected live mode matches the API configuration. Set `ZAPUPI_CASHIER_ID` where the merchant needs to select a sub-cashier. The provider describes this field as optional.
- Route `/api/payments/zapupi/webhook` through trusted ingress. Allowlist the gateway IP shown in the merchant dashboard at the edge, remove any incoming `x-zapupi-webhook-secret` header, and inject the configured `ZAPUPI_WEBHOOK_SECRET` after the source check. Protect the upstream from direct access. This header belongs to WAREZONE's edge and backend. ZapUPI's public docs provide the gateway IP configuration and webhook body, without a signing specification.
- Verify the MongoDB replica set and unique order, provider-transaction and ledger indexes before enabling any funds flow. Existing index names and duplicate historical transaction IDs need a deployment check.

[ZapUPI API reference](https://zapupi.com/docs) ? [ZapUPI dashboard configuration](https://panel.zapupi.com/api-keys)

## Settlement and reconciliation

The server creates a local order before contacting the provider and saves the order owner, amount and currency on the server. A callback only queues verification through the authenticated order-status request. A matching order ID, expected INR currency, exact order and paid amounts, transaction ID and expected provider environment are required before settlement. A missing currency field is interpreted as INR under the documented INR-only API contract. Portal and app redirects are presentation signals.

The backend acknowledges accepted callbacks with HTTP 200 and asks the provider to retry transient verification failures with a non-200 response. The owner can also check order status. Wallet credit and paid-tournament fulfillment commit their financial and fulfillment records atomically. Uncredited legacy orders require a fresh authenticated status check. An uncredited order with a previously applied ledger marker requires manual reconciliation because older releases could save that marker before changing the wallet. The old webhook-only repair command is disabled.

A sandbox `Order not found` remains pending until the provider can produce authoritative status. Review older paid orders without fulfillment and reimburse or resolve paid orders whose tournament capacity is no longer available before rollout.
