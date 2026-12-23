import "server-only";
import { recordAudit } from "@/server/audit";
import type { CurrentUser } from "@/lib/auth";
import { orderAccessWhere } from "@/server/order-access";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { BusinessError } from "@/lib/errors";
import { nextStatus, type TransactionKind } from "@/lib/workflow";
import { idSchema, transactionSchema, type TransactionInput } from "@/validations/shared";
import { createOrderSchema, orderSchema, type OrderInput } from "@/validations/order.schema";
import type { TransactionRow } from "@/types/features";
import { purchaseCreateSchema } from "@/validations/purchase-create.schema";
import { createProductInTransaction } from "./inventory.service";
import { canWrite } from "@/lib/access";
import { assertNoDuplicateContact } from "@/server/record-duplicates";
import { inventoryCostChange } from "@/server/inventory-cost";
import { postLedgerEntries } from "@/server/ledger-posting";
import { philippineDate } from "@/lib/feature-list";

export async function listTransactions(kind: TransactionKind, user: CurrentUser): Promise<TransactionRow[]> {
  const where = orderAccessWhere(user, kind);
  if (kind === "sales") {
    const rows = await prisma.orders.findMany({ where, include: { customers: { select: { name: true } }, users: { select: { name: true } }, order_items: { include: { products: { select: { name: true, sku: true } } } } }, orderBy: [{ order_date: "desc" }, { id: "desc" }] });
    return rows.map(row => ({ id: row.id.toString(), party: row.customers.name, partyId: row.customer_id.toString(), timestamp: row.order_date.toISOString(), status: row.status, total: row.total_amount.toFixed(2), createdBy: row.users.name, items: row.order_items.map(item => ({ id: item.id.toString(), productId: item.product_id.toString(), name: item.products.name, sku: item.products.sku, quantity: item.quantity, unitPrice: item.unit_price.toFixed(2), lineTotal: item.line_total.toFixed(2) })) }));
  }
  const rows = await prisma.purchase_orders.findMany({ where, include: { suppliers: { select: { name: true } }, users: { select: { name: true } }, purchase_payments: { orderBy: [{ payment_date: "asc" }, { id: "asc" }], select: { id: true, amount: true, payment_date: true, reference: true } }, purchase_items: { include: { products: { select: { name: true, sku: true } } } } }, orderBy: [{ purchase_date: "desc" }, { id: "desc" }] });
  return rows.map(row => ({ id: row.id.toString(), party: row.suppliers.name, partyId: row.supplier_id.toString(), timestamp: row.purchase_date.toISOString(), status: row.status, total: row.total_amount.toFixed(2), createdBy: row.users.name, payments: row.purchase_payments.map(payment => ({ id: payment.id.toString(), amount: payment.amount.toFixed(2), date: payment.payment_date.toISOString().slice(0, 10), reference: payment.reference })), items: row.purchase_items.map(item => ({ id: item.id.toString(), productId: item.product_id.toString(), name: item.products.name, sku: item.products.sku, quantity: item.quantity, unitPrice: item.unit_price.toFixed(2), lineTotal: item.line_total.toFixed(2) })) }));
}

export async function prepareTransaction(tx: Prisma.TransactionClient, kind: TransactionKind, data: TransactionInput | OrderInput, user: CurrentUser) {
  const walkInCustomer = kind === "sales" && "walkInCustomer" in data ? data.walkInCustomer : undefined;
  if (walkInCustomer) await assertNoDuplicateContact(tx, "customers", walkInCustomer);
  const party = walkInCustomer
    ? await tx.customers.create({ data: { name: walkInCustomer.name, status: "ACTIVE" } })
    : data.partyId ? (kind === "sales" ? await tx.customers.findUnique({ where: { id: BigInt(data.partyId) } }) : await tx.suppliers.findUnique({ where: { id: BigInt(data.partyId) } })) : null;
  if (!party || party.status !== "ACTIVE") throw new BusinessError(kind === "sales" ? "Select an active customer." : "Select an active supplier.", 400);
  if (walkInCustomer) await recordAudit(tx, user, { action: "CUSTOMER_CREATED", entity: "CUSTOMER", entityId: party.id, after: party });
  const partyId = party.id;
  const products = await tx.products.findMany({ where: { id: { in: data.items.map(item => BigInt(item.productId)) }, status: "ACTIVE" } });
  const productsById = new Map(products.map(product => [product.id.toString(), product]));
  const items = data.items.map((item, index) => {
    const product = productsById.get(item.productId);
    if (!product) throw new BusinessError(`The product on line ${index + 1} is unavailable. Select an active product.`, 400);
    if (kind === "sales" && item.quantity > product.stock_qty) {
      throw new BusinessError(`Insufficient stock for ${product.name}. Available: ${product.stock_qty}. Requested: ${item.quantity}.`);
    }
    const price = kind === "sales" ? product.selling_price : item.unitPrice === undefined ? product.unit_cost : new Prisma.Decimal(item.unitPrice);
    return { product_id: product.id, quantity: item.quantity, unit_price: price, line_total: price.mul(item.quantity) };
  });
  const total = items.reduce((sum, item) => sum.add(item.line_total), new Prisma.Decimal(0));
  if (total.lte(0)) throw new BusinessError(kind === "sales" ? "The sales total must be positive." : "The purchase total must be positive. Review the product unit costs.", 400);
  if (total.gt("9999999999.99")) throw new BusinessError("The total exceeds PHP 9,999,999,999.99. Reduce quantities or split this transaction.", 400);
  return { partyId, items, total, date: new Date(data.date + "T00:00:00+08:00") };
}

export async function createTransaction(kind: TransactionKind, input: unknown, user: CurrentUser) {
  orderAccessWhere(user, kind, true);
  const userId = user.id;
  const data = kind === "sales" ? createOrderSchema.parse(input) : purchaseCreateSchema.parse(input);
  if (data.items.some(item => "newProduct" in item && item.newProduct) && !canWrite(user.role, "inventory")) {
    throw new BusinessError("Your role does not allow creating products.", 403);
  }
  return prisma.$transaction(async tx => {
    const resolvedItems: TransactionInput["items"] = [];
    for (const item of data.items) {
      if ("newProduct" in item && item.newProduct) {
        const product = await createProductInTransaction(tx, item.newProduct, user.id);
        resolvedItems.push({ productId: product.id.toString(), quantity: item.quantity, unitPrice: item.unitPrice });
      } else if (item.productId !== undefined) {
        resolvedItems.push({ productId: item.productId, quantity: item.quantity, unitPrice: item.unitPrice });
      }
    }
    const { partyId, items, total, date } = await prepareTransaction(tx, kind, { ...data, items: resolvedItems }, user);
    // Approved rule: tax-free sales; prices are snapshots of current product prices.
    const row = kind === "sales"
      ? await tx.orders.create({ data: { customer_id: partyId, created_by: userId, order_date: date, subtotal: total, tax: 0, total_amount: total, order_items: { create: items } } })
      : await tx.purchase_orders.create({ data: { supplier_id: partyId, created_by: userId, purchase_date: date, total_amount: total, purchase_items: { create: items } } });
    await recordAudit(tx, user, { action: kind === "sales" ? "ORDER_CREATED" : "PURCHASE_CREATED", entity: kind === "sales" ? "ORDER" : "PURCHASE_ORDER", entityId: row.id, after: { ...row, [kind === "sales" ? "order_items" : "purchase_items"]: items } });
    if (kind === "sales" && "payment" in data && data.payment === "paid") {
      await applyTransition(tx, kind, row.id, "complete", user);
    }
    return { id: row.id.toString() };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function editTransaction(kind: TransactionKind, recordId: string, input: unknown, user: CurrentUser) {
  const scope = orderAccessWhere(user, kind, true);
  const id = BigInt(idSchema.parse(recordId));
  const data = kind === "sales" ? orderSchema.parse(input) : transactionSchema.parse(input);
  return prisma.$transaction(async tx => {
    const existing = kind === "sales"
      ? await tx.orders.findUnique({ where: { id, ...scope }, include: { order_items: true } })
      : await tx.purchase_orders.findUnique({ where: { id, ...scope }, include: { purchase_items: true } });
    if (!existing) throw new BusinessError("Transaction not found.", 404);
    const pricedData = kind === "purchasing" && "purchase_items" in existing ? { ...data, items: data.items.map(item => ({ ...item, unitPrice: item.unitPrice ?? existing.purchase_items.find(saved => saved.product_id.toString() === item.productId)?.unit_price.toFixed(2) })) } : data;
    const { partyId, items, total, date } = await prepareTransaction(tx, kind, pricedData, user);
    const changed = kind === "sales"
      ? await tx.orders.updateMany({ where: { id, ...scope, status: "PENDING" }, data: { customer_id: partyId, order_date: date, subtotal: total, tax: 0, total_amount: total, updated_at: new Date() } })
      : await tx.purchase_orders.updateMany({ where: { id, ...scope, status: "PENDING" }, data: { supplier_id: partyId, purchase_date: date, total_amount: total, updated_at: new Date() } });
    if (changed.count !== 1) throw new BusinessError("Only pending orders can be edited. Refresh and try again.");
    if (kind === "sales") {
      await tx.order_items.deleteMany({ where: { order_id: id } });
      await tx.order_items.createMany({ data: items.map(item => ({ ...item, order_id: id })) });
    } else {
      await tx.purchase_items.deleteMany({ where: { purchase_order_id: id } });
      await tx.purchase_items.createMany({ data: items.map(item => ({ ...item, purchase_order_id: id })) });
    }
    await recordAudit(tx, user, { action: kind === "sales" ? "ORDER_UPDATED" : "PURCHASE_UPDATED", entity: kind === "sales" ? "ORDER" : "PURCHASE_ORDER", entityId: id, before: existing, after: { id, customer_id: kind === "sales" ? partyId : undefined, supplier_id: kind === "purchasing" ? partyId : undefined, [kind === "sales" ? "order_date" : "purchase_date"]: date, status: "PENDING", total_amount: total, [kind === "sales" ? "order_items" : "purchase_items"]: items } });
    return { id: id.toString() };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function transitionTransaction(kind: TransactionKind, recordId: string, action: string, user: CurrentUser) {
  orderAccessWhere(user, kind, true);
  const id = BigInt(idSchema.parse(recordId));
  return prisma.$transaction(tx => applyTransition(tx, kind, id, action, user), { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

async function applyTransition(tx: Prisma.TransactionClient, kind: TransactionKind, id: bigint, action: string, user: CurrentUser) {
  const scope = orderAccessWhere(user, kind, true);
  const row = kind === "sales" ? await tx.orders.findUnique({ where: { id, ...scope }, include: { order_items: true } }) : await tx.purchase_orders.findUnique({ where: { id, ...scope }, include: { purchase_items: true } });
  if (!row) throw new BusinessError("Transaction not found.", 404);
  const status = nextStatus(kind, row.status, action);
  if (kind === "purchasing" && action === "complete" && "purchase_date" in row && philippineDate(row.purchase_date.toISOString()) > philippineDate(new Date().toISOString())) throw new BusinessError("A future-dated purchase cannot be received yet.");
  const changed = kind === "sales"
    ? await tx.orders.updateMany({ where: { id, ...scope, status: row.status }, data: { status, updated_at: new Date() } })
    : await tx.purchase_orders.updateMany({ where: { id, ...scope, status: row.status }, data: { status, updated_at: new Date() } });
  if (changed.count !== 1) throw new BusinessError("Another operation changed this transaction. Refresh and try again.");
  const auditTransition = () => recordAudit(tx, user, { action: (kind === "sales" ? "ORDER_" : "PURCHASE_") + status, entity: kind === "sales" ? "ORDER" : "PURCHASE_ORDER", entityId: id, before: { status: row.status }, after: { status, total_amount: row.total_amount } });
  if (action !== "complete") { await auditTransition(); return { id: id.toString(), status }; }
  const items = "order_items" in row ? row.order_items : row.purchase_items;
  if (!items.length || row.total_amount.lte(0)) throw new BusinessError("This transaction has no valid positive total.");
  const itemTotal = items.reduce((sum, item) => {
    if (item.quantity <= 0 || !item.line_total.equals(item.unit_price.mul(item.quantity))) throw new BusinessError("The order has inconsistent line totals.");
    return sum.add(item.line_total);
  }, new Prisma.Decimal(0));
  const expectedTotal = "tax" in row ? itemTotal.add(row.tax) : itemTotal;
  if (!expectedTotal.equals(row.total_amount) || ("subtotal" in row && !row.subtotal.equals(itemTotal))) throw new BusinessError("The order total does not match its product lines.");
  await postTransactionEffects(tx, kind, id, items, row.total_amount, user);
  await auditTransition();
  return { id: id.toString(), status };
}

type StockItem = { product_id: bigint; quantity: number; unit_price: Prisma.Decimal };

export async function postTransactionEffects(tx: Prisma.TransactionClient, kind: TransactionKind, id: bigint, items: StockItem[], total: Prisma.Decimal, user: CurrentUser, bulkMovements = false) {
  const reference = kind === "sales" ? "ORDER" : "PURCHASE_ORDER";
  const userId = user.id;
  let costOfGoods = new Prisma.Decimal(0);
  const movementCosts = new Map<bigint, Prisma.Decimal>();
  // Sort locks consistently; a conditional decrement prevents concurrent overselling.
  for (const item of [...items].sort((a, b) => a.product_id < b.product_id ? -1 : a.product_id > b.product_id ? 1 : 0)) {
    const before = await tx.products.findUnique({ where: { id: item.product_id } });
    if (!before || before.status !== "ACTIVE") throw new BusinessError("A product is unavailable or inactive. Review the order.");
    if (kind === "sales" && before.stock_qty < item.quantity) throw new BusinessError(`Insufficient stock for ${before.name}. Available: ${before.stock_qty}.`);
    const cost = inventoryCostChange(before, item.quantity, kind === "sales" ? "out" : "in", kind === "purchasing" ? item.unit_price : undefined);
    const changedStock = await tx.products.updateMany({
      where: { id: item.product_id, status: "ACTIVE", inventory_value: before.inventory_value, ...(kind === "sales" ? { stock_qty: { gte: item.quantity } } : { stock_qty: { lte: 2147483647 - item.quantity } }) },
      data: { stock_qty: kind === "sales" ? { decrement: item.quantity } : { increment: item.quantity }, inventory_value: cost.value, unit_cost: cost.averageCost, updated_at: new Date() },
    });
    if (changedStock.count !== 1) {
      const product = await tx.products.findUnique({ where: { id: item.product_id }, select: { name: true, stock_qty: true, status: true } });
      if (kind === "purchasing") {
        if (!product) throw new BusinessError(`Product #${item.product_id} is no longer available. Select an active product.`);
        if (product.status !== "ACTIVE") throw new BusinessError(`Cannot receive ${product.name}: this product is inactive.`);
        throw new BusinessError(`Cannot receive ${product.name}: adding ${item.quantity} to the current stock of ${product.stock_qty} would exceed 2,147,483,647.`);
      }
      throw new BusinessError(`Insufficient stock or inactive product: ${product?.name ?? "Product"}. Available: ${product?.stock_qty ?? 0}.`);
    }
    // The existing PostgreSQL constraint stores positive magnitudes for every type.
    movementCosts.set(item.product_id, cost.amount);
    if (kind === "sales") costOfGoods = costOfGoods.add(cost.amount);
    if (!bulkMovements) await tx.inventory_movements.create({ data: { product_id: item.product_id, type: kind === "sales" ? "SALE" : "PURCHASE", quantity: item.quantity, cost_amount: cost.amount, reference_type: reference, reference_id: id, created_by: userId } });
  }
  if (bulkMovements) await tx.inventory_movements.createMany({ data: items.map(item => ({ product_id: item.product_id, type: kind === "sales" ? "SALE" : "PURCHASE", quantity: item.quantity, cost_amount: movementCosts.get(item.product_id), reference_type: reference, reference_id: id, created_by: userId })) });
  // Approved rules: cash sale revenue, or inventory received on supplier credit.
  const accounts = kind === "sales" ? ["Cash", "Sales Revenue"] : ["Inventory", "Accounts Payable"];
  await postLedgerEntries(tx, accounts.map((account, index) => ({ account_name: account, entry_type: index === 0 ? "DEBIT" : "CREDIT", amount: total, reference_type: reference, reference_id: id, description: kind === "sales" ? "Completed cash sale" : "Purchase inventory received on credit", created_by: userId })));
  if (costOfGoods.gt("9999999999.99")) throw new BusinessError("The inventory cost exceeds the ledger limit. Split this sale into smaller orders.");
  if (kind === "sales" && costOfGoods.gt(0)) await postLedgerEntries(tx, ["Cost of Goods Sold", "Inventory"].map((account, index) => ({ account_name: account, entry_type: index === 0 ? "DEBIT" : "CREDIT", amount: costOfGoods, reference_type: reference, reference_id: id, description: "Moving weighted average cost of completed sale", created_by: userId })));
  await recordAudit(tx, user, { action: "LEDGER_POSTED", entity: "LEDGER", entityId: id, after: { reference_type: reference, reference_id: id, amount: total, cost_amount: costOfGoods, name: accounts.join(" / ") } });
}
