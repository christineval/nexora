"use client";
import { useGuestPreview } from "@/components/ui/GuestPreviewProvider";
import FormLabel from "@/components/ui/FormLabel";
import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { control, iconButton, primaryButton, secondaryButton } from "@/components/ui/feature-styles";
import { philippineDate } from "@/lib/feature-list";
import { numericInputProps } from "@/lib/numeric-input";
import { formatCurrency } from "@/lib/utils";
import type { ProductRow } from "@/types/views";
import type { ContactRow, TransactionRow } from "@/types/features";
import type { TransactionInput } from "@/validations/shared";
import { createOrderSchema, orderSchema, type OrderInput } from "@/validations/order.schema";
import { transactionSchema } from "@/validations/shared";
import { useNotifications } from "@/components/ui/SnackbarProvider";
import { validationMessages } from "@/lib/validation-errors";
import { normalizeIdentity } from "@/lib/record-identity";

export default function TransactionForm({ kind, parties, products, saving, onSubmit, initialRow }: { kind: "sales" | "purchasing"; parties: ContactRow[]; products: ProductRow[]; saving: boolean; onSubmit: (data: TransactionInput | (OrderInput & { payment?: "pending" | "paid" })) => void; initialRow?: TransactionRow }) {
  const isGuest = useGuestPreview();
  const { notify } = useNotifications();
  const customerTabsId = useId();
  const [customerMode, setCustomerMode] = useState<"walk-in" | "registered">("registered");
  const [payment, setPayment] = useState("pending");
  const [walkInName, setWalkInName] = useState("");
  const walkIn = kind === "sales" && customerMode === "walk-in";
  const duplicateCustomer = walkIn && parties.some(party => normalizeIdentity(party.name) === normalizeIdentity(walkInName));
  const [lines, setLines] = useState(initialRow ? initialRow.items.map((item, key) => ({ key, productId: item.productId, quantity: item.quantity, unitPrice: item.unitPrice })) : [{ key: 0, productId: "", quantity: 1, unitPrice: "" }]);
  const [nextKey, setNextKey] = useState(initialRow?.items.length ?? 1);
  const [partyId, setPartyId] = useState(initialRow?.partyId ?? "");
  const party = parties.find(row => row.id === partyId);
  const active = products.filter(product => product.status === "ACTIVE");
  const total = lines.reduce((sum, line) => { const product = products.find(product => product.productId === line.productId); return sum + (product ? (kind === "sales" ? product.sellingPrice : Number(line.unitPrice)) * line.quantity : 0); }, 0);
  
  function change(key: number, field: "productId" | "quantity" | "unitPrice", value: string) { setLines(current => current.map(line => line.key === key ? { ...line, [field]: field === "quantity" ? Number(value) : value, ...(field === "productId" ? { unitPrice: products.find(product => product.productId === value)?.unitCost.toFixed(2) ?? "" } : {}) } : line)); }
  
  return <form className="mt-5 space-y-5" onSubmit={event => {
    event.preventDefault(); if (isGuest) return; const data = new FormData(event.currentTarget);
    const result = (kind === "purchasing" ? transactionSchema : initialRow ? orderSchema : createOrderSchema).safeParse({ payment, ...(walkIn ? { walkInCustomer: { name: walkInName.trim() } } : { partyId }), date: String(data.get("date")), items: lines.map(line => ({ productId: line.productId, quantity: line.quantity, ...(kind === "purchasing" ? { unitPrice: line.unitPrice } : {}) })) });
    if (!result.success) { notify(validationMessages(result.error.issues, "Line")[0], "error"); return; }
    if (duplicateCustomer) { notify("A customer with this name already exists. Select Registered Customers to use the existing record.", "error"); return; }
    if (total <= 0 || total > 9999999999.99) { notify("The total must be positive and cannot exceed PHP 9,999,999,999.99.", "error"); return; }
    if (!walkIn && !parties.some(party => party.id === partyId && party.status === "ACTIVE")) { notify("Select an active " + (kind === "sales" ? "customer." : "supplier."), "error"); return; }
    for (const line of lines) { const product = active.find(product => product.productId === line.productId); if (!product || (kind === "sales" && line.quantity > product.stockQty)) { notify(product ? `Insufficient stock for ${product.name}. Available: ${product.stockQty}.` : "Select active products for every line.", "error"); return; } }
    onSubmit(result.data);
  }}><fieldset disabled={saving} className="space-y-5">
    {kind === "sales" && <div role="tablist" aria-label="Customer type" className="flex w-fit max-w-full rounded-full bg-slate-100 p-1 dark:bg-neutral-800">
      {(["walk-in", "registered"] as const).map(mode => <button
        key={mode} type="button" role="tab" id={customerTabsId + "-" + mode}
        aria-selected={customerMode === mode} aria-controls={customerTabsId + "-panel"}
        tabIndex={customerMode === mode ? 0 : -1}
        className={"rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-500 " + (customerMode === mode ? "bg-violet-600 text-white shadow-sm" : "text-slate-600 hover:text-violet-600 dark:text-neutral-300 dark:hover:text-violet-300")}
        onClick={() => setCustomerMode(mode)}
        onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const nextMode = event.key === "Home" ? "walk-in" : event.key === "End" ? "registered" : mode === "walk-in" ? "registered" : "walk-in";
          setCustomerMode(nextMode);
          document.getElementById(customerTabsId + "-" + nextMode)?.focus();
        }}
      >{mode === "walk-in" ? "Walk-in Customers" : "Registered Customers"}</button>)}
    </div>}
    
    <div id={kind === "sales" ? customerTabsId + "-panel" : undefined} role={kind === "sales" ? "tabpanel" : undefined} aria-labelledby={kind === "sales" ? customerTabsId + "-" + customerMode : undefined} className="space-y-4">
    <div className="grid gap-4 sm:grid-cols-2">{walkIn ? <FormLabel label="Customer name" required className="grid gap-1.5 text-sm"><input required maxLength={150} className={control} value={walkInName} onChange={event => setWalkInName(event.target.value)} /></FormLabel> : <FormLabel label={(kind === "sales" ? "Customer" : "Supplier")} required className="grid gap-1.5 text-sm"><select required className={control} value={partyId} onChange={event => setPartyId(event.target.value)}><option value="">Select {kind === "sales" ? "customer" : "supplier"}</option>{parties.filter(row => row.status === "ACTIVE").map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></FormLabel>}<FormLabel label={(kind === "sales" ? "Order" : "Purchase") + " date"} required className="grid gap-1.5 text-sm"><input name="date" type="date" max={philippineDate(new Date().toISOString())} required className={control} defaultValue={philippineDate(initialRow?.timestamp ?? new Date().toISOString())} /></FormLabel></div>
    {walkIn && <p className="text-sm text-slate-500 dark:text-neutral-400">A new customer record will be created with this order. For an existing customer, use Registered Customers.</p>}
    {duplicateCustomer && <p role="alert" className="text-sm text-red-600 dark:text-red-400">A customer with this name already exists. Select Registered Customers to use the existing record.</p>}
    
    {!walkIn && party && <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-neutral-800"><p className="font-medium">{party.name}</p><p className="mt-1 text-slate-500 dark:text-neutral-400">{[party.email, party.phone, party.address].filter(Boolean).join(" · ") || "No contact details recorded"}</p></div>}
    </div>
    
    <div className="flex items-center justify-between"><h3 className="text-sm font-semibold">Products</h3><button type="button" className={secondaryButton} disabled={lines.length >= 100 || lines.length >= active.length} onClick={() => { setLines(current => [...current, { key: nextKey, productId: "", quantity: 1, unitPrice: "" }]); setNextKey(nextKey + 1); }}><Plus className="size-4" />Add line</button></div>
    
    {lines.map((line, index) => { const product = active.find(product => product.productId === line.productId); const price = product ? (kind === "sales" ? product.sellingPrice : Number(line.unitPrice) || 0) : 0;
      return <div key={line.key} className={"grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_32px] items-end gap-3 rounded-lg border border-slate-200 p-3 dark:border-neutral-700 " + (kind === "sales" ? "sm:grid-cols-[minmax(0,1fr)_90px_100px_32px]" : "sm:grid-cols-[minmax(0,1fr)_80px_110px_100px_32px]")}>
        <FormLabel label={"Product " + (index + 1)} required className="col-span-3 grid min-w-0 gap-1.5 text-xs sm:col-span-1"><select required className={control + " min-w-0"} value={line.productId} onChange={event => change(line.key, "productId", event.target.value)}><option value="">Select product</option>{active.filter(product => product.productId === line.productId || !lines.some(other => other.productId === product.productId)).map(product => <option key={product.productId} value={product.productId}>{product.name} ({product.sku})</option>)}</select></FormLabel>
        <FormLabel label="Quantity" required className="grid gap-1.5 text-xs"><input {...numericInputProps()} type="number" min={1} max={2147483647} step={1} required className={control} value={line.quantity || ""} onChange={event => change(line.key, "quantity", event.target.value)} /></FormLabel>
        {kind === "purchasing" && <FormLabel label={"Unit cost " + (index + 1) + " (PHP)"} required className="grid gap-1.5 text-xs"><input {...numericInputProps(true)} type="text" required inputMode="decimal" pattern="[0-9]{1,10}([.][0-9]{1,2})?" className={control} value={line.unitPrice} onChange={event => change(line.key, "unitPrice", event.target.value)} /></FormLabel>}
        <div className={"grid gap-1.5 text-xs " + (kind === "purchasing" ? "col-span-2 sm:col-span-1" : "")}>
          <span>Line total</span>
          <div className="flex h-10 items-center text-sm font-medium">{formatCurrency(price * line.quantity)}</div></div>
        
        <button type="button" aria-label={"Remove product " + (index + 1)} className={iconButton} disabled={lines.length === 1} onClick={() => setLines(current => current.filter(other => other.key !== line.key))}><Trash2 className="size-4" /></button>
        <p aria-hidden={!product} className="col-span-3 col-start-1 min-h-7 text-xs leading-5 text-slate-500 sm:col-span-1 dark:text-neutral-400">{product ? formatCurrency(price) + " / unit \u00b7 " + product.stockQty + " in stock" : "\u00a0"}</p>
        {kind === "purchasing" && product && price > product.sellingPrice && <p role="status" className="col-span-full text-xs text-amber-700 dark:text-amber-400">This purchase cost exceeds the current selling price of {formatCurrency(product.sellingPrice)}. Review your selling price separately.</p>}
      </div>;
    })}
    {!active.length && <p className="text-sm text-amber-600">Create an active product before entering an order.</p>}
    {kind === "sales" && !initialRow && <fieldset className="space-y-2 text-sm">
      <legend className="font-medium">Payment status</legend>
      <label className="flex items-center gap-2"><input type="radio" name="payment" value="paid" checked={payment === "paid"} onChange={() => setPayment("paid")} />Paid immediately (full cash payment received)</label>
      <label className="flex items-center gap-2"><input type="radio" name="payment" value="pending" checked={payment === "pending"} onChange={() => setPayment("pending")} />Pending payment</label>
    </fieldset>}
    <div className="rounded-lg bg-violet-50 p-4 dark:bg-violet-950/30">
      <p className="text-right font-semibold">Estimated total: {formatCurrency(total)}</p><p className="mt-2 text-xs text-slate-500 dark:text-neutral-400">Prices and totals are calculated again on the server. {kind === "sales" ? (payment === "paid" ? "This completes the sale, deducts stock and records cash received." : "Stock is not reserved. Mark as paid before releasing products.") : "Entered purchase costs are saved on this order. Stock and average cost change when it is received; payment is recorded separately."}</p></div>
    
    <div className="flex justify-end"><button type="submit" disabled={isGuest || saving || duplicateCustomer || !active.length || (walkIn ? !walkInName.trim() : !parties.some(row => row.status === "ACTIVE"))} className={primaryButton}>{saving ? "Saving..." : initialRow ? "Save pending order" : kind === "purchasing" ? "Create pending purchase" : payment === "paid" ? "Complete paid sale" : "Create pending order"}</button></div>
  </fieldset></form>;
}
