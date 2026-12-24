# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Business staff come first. Sales staff handle customers and orders. Inventory staff manage products, suppliers, purchases and stock movements. Finance staff review the ledger and reports. Administrators manage access and review audit history.

Portfolio reviewers are a secondary audience. They explore the read-only guest demo without an employee account.

## Product Purpose

Nexora helps staff enter and complete everyday transactions quickly. Success means staff can find the right records, review quantities and amounts, and tell when the transaction has succeeded.

## Positioning

One business event connects orders, inventory and finance. A paid sale or received purchase updates stock, records the movement and posts the related ledger entries in one transaction. Staff can follow the effects without entering the same event in each module.

## Operating Context

- Sales staff can select a registered customer or enter a walk-in name. Pending orders do not reserve stock. Release goods only after full cash payment and successful completion.
- Inventory staff can receive an ordered purchase or review a receipt or invoice for goods already received. Supplier payments are separate and may be partial.
- Use Philippine pesos (PHP) and Asia/Manila dates. Reports count completed sales and received purchases.

## Capabilities and Constraints

Enforce module permissions on the server. Within their permitted modules, non-admin staff can access only orders they created, including in histories, reports and dashboard totals. Administrators can access all orders.

Guests browse the bundled snapshot only. Keep creation, editing, administration and audit access unavailable to guests.

## Evidence on Hand

- `src/server/demo/guest-snapshot.json` supplies demo records. See `docs/guest-snapshot.md` for limitations.
- `src/lib/access.ts` defines module access. The README documents workflows and accounting rules.

## Product Principles

1. Prioritize frequent staff tasks over portfolio presentation.
2. Reduce repeated entry. Reuse existing records and let staff review imported values before saving.
3. Make the next valid action clear. Explain what blocks completion and how to correct it.
4. Show success only after the server commits the transaction. Preserve the audit trail.

## Accessibility & Inclusion

Use visible field labels, keyboard-accessible controls and text for status. Keep tables usable on smaller screens and give actionable feedback for errors and empty results.
