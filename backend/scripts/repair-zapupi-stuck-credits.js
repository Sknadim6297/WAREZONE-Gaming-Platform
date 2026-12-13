// Legacy repair trusted stored webhook payloads. Use authenticated status
// reconciliation and review ambiguous historical ledgers with finance.
console.error('Webhook-only payment repair is disabled. See docs/ZAPUPI_PAYMENT.md.');
process.exitCode = 1;
