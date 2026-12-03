import { sql } from './db';
import {
  Product,
  Customer,
  OrderRow,
  OrderItemRow,
  OrderWithRelations,
  CartItem,
  Expense,
  PaymentMode,
  AdvanceOrderRow,
  AdvanceOrderItemRow,
  AdvanceOrderStatus,
  AdvanceOrderWithRelations,
  ExpenseCategory,
} from './types';
import { advanceCharges } from './advanceCharges';
import { ensureSchema } from './schema';


const round2 = (n: number) => Math.round(n * 100) / 100;

// Utility to generate a unique ID
const uid = () => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

/**
 * `upsertCustomer` relies on `ON CONFLICT (phone)`, which Postgres only accepts
 * when a UNIQUE constraint exists on that column. schema.sql originally created a
 * plain (non-unique) index, so every sale that involved a customer phone failed
 * with "there is no unique or exclusion constraint matching the ON CONFLICT
 * specification". This promotes the index to UNIQUE and is idempotent.
 */
async function ensureCustomerSchema(): Promise<void> {
  return ensureSchema();
}

// The per-area ensure* helpers all share one cached migration (lib/schema.ts).
async function ensurePaymentSchema(): Promise<void> {
  return ensureSchema();
}

export const dbStore = {
  // CATALOGUE
  async listProducts(): Promise<Product[]> {
    await ensureSchema();
    const rows = await sql`SELECT id, name, description, selling_price, created_at FROM products ORDER BY lower(name) ASC`;
    return rows as Product[];
  },

  async addProduct(input: { name: string; description: string | null; selling_price: number }): Promise<Product> {
    await ensureSchema();
    const rows = await sql`
      INSERT INTO products (id, name, description, selling_price)
      VALUES (${uid()}, ${input.name}, ${input.description}, ${input.selling_price})
      RETURNING id, name, description, selling_price, created_at
    `;
    return rows[0] as Product;
  },

  async updateProduct(
    id: string,
    input: { name: string; description: string | null; selling_price: number },
  ): Promise<Product | null> {
    await ensureSchema();
    const rows = await sql`
      UPDATE products
      SET name = ${input.name}, description = ${input.description}, selling_price = ${input.selling_price}
      WHERE id = ${id}
      RETURNING id, name, description, selling_price, created_at
    `;
    return (rows[0] as Product) ?? null;
  },

  async deleteProduct(id: string): Promise<void> {
    await ensureSchema();
    await sql`DELETE FROM products WHERE id = ${id}`;
  },

  // CUSTOMERS
  async upsertCustomer(name: string, phone: string, address?: string | null): Promise<Customer> {
    await ensureCustomerSchema();
    const id = uid();
    const rows = await sql`
      INSERT INTO customers (id, name, phone, address)
      VALUES (${id}, ${name}, ${phone}, ${address || null})
      ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, address = EXCLUDED.address
      RETURNING *
    `;
    return rows[0] as Customer;
  },

  // ORDERS
  async orderIdExists(id: string): Promise<boolean> {
    const rows = await sql`SELECT 1 FROM orders WHERE id = ${id} LIMIT 1`;
    return rows.length > 0;
  },

  async listOrdersWithRelations(): Promise<OrderWithRelations[]> {
    const orders = await sql`
      SELECT o.*, c.name as customer_name, c.phone as customer_phone, c.address as customer_address
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      ORDER BY o.created_at DESC
    `;

    if (orders.length === 0) return [];

    const orderIds = orders.map((o: any) => o.id);
    const items = await sql`
      SELECT * FROM order_items
      WHERE order_id = ANY(${orderIds})
    `;

    return orders.map((o: any) => ({
      ...o,
      items: items.filter((i: any) => i.order_id === o.id) as OrderItemRow[],
    })) as OrderWithRelations[];
  },

  async getOrderWithRelations(id: string): Promise<OrderWithRelations | null> {
    const orders = await sql`
      SELECT o.*, c.name as customer_name, c.phone as customer_phone, c.address as customer_address
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      WHERE o.id = ${id}
    `;
    if (orders.length === 0) return null;

    const items = await sql`SELECT * FROM order_items WHERE order_id = ${id}`;

    return {
      ...(orders[0] as any),
      items: items as OrderItemRow[],
    } as OrderWithRelations;
  },

  async deleteOrder(id: string): Promise<void> {
    // Order items are removed via ON DELETE CASCADE.
    await sql`DELETE FROM orders WHERE id = ${id}`;
  },

  // EXPENSES
  // EXPENSE CATEGORIES
  async listExpenseCategories(): Promise<ExpenseCategory[]> {
    await ensureSchema();
    const rows = await sql`SELECT * FROM expense_categories ORDER BY lower(name) ASC`;
    return rows as ExpenseCategory[];
  },

  /** Returns null when a category with this name (any letter case) already exists. */
  async addExpenseCategory(name: string): Promise<ExpenseCategory | null> {
    await ensureSchema();
    const rows = await sql`
      INSERT INTO expense_categories (id, name) VALUES (${uid()}, ${name})
      ON CONFLICT DO NOTHING
      RETURNING *
    `;
    return (rows[0] as ExpenseCategory) ?? null;
  },

  async setExpenseCategoryActive(id: string, active: boolean): Promise<ExpenseCategory | null> {
    await ensureSchema();
    const rows = await sql`
      UPDATE expense_categories SET is_active = ${active} WHERE id = ${id} RETURNING *
    `;
    return (rows[0] as ExpenseCategory) ?? null;
  },

  /** Expenses already filed under it keep their category name. */
  async deleteExpenseCategory(id: string): Promise<void> {
    await ensureSchema();
    await sql`DELETE FROM expense_categories WHERE id = ${id}`;
  },

  async listExpenses(): Promise<Expense[]> {
    const rows = await sql`
      SELECT * FROM expenses
      ORDER BY expense_date DESC, created_at DESC
    `;
    return rows as Expense[];
  },

  async addExpense(input: {
    title: string;
    category: string;
    amount: number;
    payment_mode: string;
    notes: string | null;
    expense_date: string;
  }): Promise<Expense> {
    const id = uid();
    const rows = await sql`
      INSERT INTO expenses (id, title, category, amount, payment_mode, notes, expense_date)
      VALUES (
        ${id}, ${input.title}, ${input.category}, ${input.amount},
        ${input.payment_mode}, ${input.notes}, ${input.expense_date}
      )
      RETURNING *
    `;
    return rows[0] as Expense;
  },

  async updateExpense(id: string, patch: Partial<Expense>): Promise<Expense | null> {
    if (Object.keys(patch).length === 0) {
      const rows = await sql`SELECT * FROM expenses WHERE id = ${id}`;
      return rows.length > 0 ? (rows[0] as Expense) : null;
    }

    if (patch.title !== undefined) await sql`UPDATE expenses SET title = ${patch.title} WHERE id = ${id}`;
    if (patch.category !== undefined) await sql`UPDATE expenses SET category = ${patch.category} WHERE id = ${id}`;
    if (patch.amount !== undefined) await sql`UPDATE expenses SET amount = ${patch.amount} WHERE id = ${id}`;
    if (patch.payment_mode !== undefined) await sql`UPDATE expenses SET payment_mode = ${patch.payment_mode} WHERE id = ${id}`;
    if (patch.notes !== undefined) await sql`UPDATE expenses SET notes = ${patch.notes} WHERE id = ${id}`;
    if (patch.expense_date !== undefined) await sql`UPDATE expenses SET expense_date = ${patch.expense_date} WHERE id = ${id}`;

    const rows = await sql`SELECT * FROM expenses WHERE id = ${id}`;
    return rows.length > 0 ? (rows[0] as Expense) : null;
  },

  async deleteExpense(id: string): Promise<void> {
    await sql`DELETE FROM expenses WHERE id = ${id}`;
  },

  // ORDER SUBMISSION
  async submitOrder(payload: {
    orderId: string;
    customerName: string;
    customerPhone: string;
    customerAddress?: string | null;
    source: 'ONLINE' | 'OFFLINE';
    isGst: boolean;
    billDate: string;
    items: CartItem[];
    discountType: 'PERCENT' | 'FIXED';
    discountValue: number;
    discountAmount: number;
    gstPercentage: number;
    gstAmount: number;
    deliveryFee: number;
    grandTotal: number;
    cashReceived: number;
    splitCash?: number;
    splitGpay?: number;
    splitCard?: number;
    paymentMode: PaymentMode;
  }): Promise<{ orderId: string }> {
    await ensurePaymentSchema();
    // Neon HTTP doesn't natively support full interactive transactions in the simple
    // API, so we run statements sequentially/concurrently which is fine at this scale.

    const customer = await this.upsertCustomer(
      payload.customerName,
      payload.customerPhone,
      payload.customerAddress,
    );

    // Each cart line becomes one order item, snapshotting its name and price.
    const finalOrderItems: Omit<OrderItemRow, 'id'>[] = payload.items.map((item) => ({
      order_id: payload.orderId,
      snapshot_name: item.name,
      snapshot_price: item.price,
      quantity: item.qty,
      offer_pct: item.offerPct ?? 0,
      original_price: (item.offerPct ?? 0) > 0 ? item.originalPrice ?? null : null,
    }));

    // Subtotal is GST-exclusive (sum of line prices × qty).
    // grand_total = subtotal - discount + GST + delivery  (GST is added on top).
    const subtotalExclusive =
      payload.grandTotal + payload.discountAmount - payload.gstAmount - payload.deliveryFee;

    await sql`
      INSERT INTO orders (
        id, customer_id, source, status, is_gst, subtotal, discount_type, discount_value,
        discount_amount, gst_percentage, gst_amount, delivery_fee, grand_total,
        cash_received, split_cash, split_gpay, split_card, payment_mode, bill_date, created_at
      ) VALUES (
        ${payload.orderId}, ${customer.id}, ${payload.source}, 'COMPLETED', ${payload.isGst},
        ${subtotalExclusive},
        ${payload.discountType}, ${payload.discountValue}, ${payload.discountAmount},
        ${payload.gstPercentage}, ${payload.gstAmount}, ${payload.deliveryFee},
        ${payload.grandTotal}, ${payload.cashReceived},
        ${payload.splitCash ?? 0}, ${payload.splitGpay ?? 0}, ${payload.splitCard ?? 0},
        ${payload.paymentMode}, ${payload.billDate}, now()
      )
    `;

    // Insert order items now that the order row exists.
    await Promise.all(
      finalOrderItems.map((oi) =>
        sql`
          INSERT INTO order_items (
            id, order_id, snapshot_name, snapshot_price, quantity, offer_pct, original_price
          ) VALUES (
            ${uid()}, ${oi.order_id},
            ${oi.snapshot_name}, ${oi.snapshot_price}, ${oi.quantity}, ${oi.offer_pct},
            ${oi.original_price}
          )
        `
      ),
    );

    return { orderId: payload.orderId };
  },

  // ADVANCE ORDERS — partial-payment holds. Revenue is recognized only when the
  // balance is collected and finalizeAdvanceOrder turns the hold into an invoice.

  /** Bill-level charge columns; NULL on orders booked before they existed. */
  async ensureAdvanceSchema(): Promise<void> {
    return ensureSchema();
  },

  async listAdvanceOrders(): Promise<AdvanceOrderWithRelations[]> {
    await this.ensureAdvanceSchema();
    const rows = await sql`
      SELECT a.*, a.delivery_date::text AS delivery_date, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address
      FROM advance_orders a
      JOIN customers c ON c.id = a.customer_id
      ORDER BY a.created_at DESC
    `;
    if (rows.length === 0) return [];

    const ids = rows.map((r: any) => r.id);
    const items = await sql`
      SELECT * FROM advance_order_items WHERE advance_order_id = ANY(${ids})
    `;

    return rows.map((r: any) => ({
      ...r,
      items: (items as AdvanceOrderItemRow[]).filter((i) => i.advance_order_id === r.id),
    })) as AdvanceOrderWithRelations[];
  },

  async getAdvanceOrder(id: string): Promise<AdvanceOrderWithRelations | null> {
    await this.ensureAdvanceSchema();
    const rows = await sql`
      SELECT a.*, a.delivery_date::text AS delivery_date, c.name AS customer_name, c.phone AS customer_phone, c.address AS customer_address
      FROM advance_orders a
      JOIN customers c ON c.id = a.customer_id
      WHERE a.id = ${id}
    `;
    if (rows.length === 0) return null;
    const items = await sql`SELECT * FROM advance_order_items WHERE advance_order_id = ${id}`;
    return { ...(rows[0] as any), items: items as AdvanceOrderItemRow[] } as AdvanceOrderWithRelations;
  },

  async advanceOrderIdExists(id: string): Promise<boolean> {
    const rows = await sql`SELECT 1 FROM advance_orders WHERE id = ${id} LIMIT 1`;
    return rows.length > 0;
  },

  async createAdvanceOrder(payload: {
    advanceOrderId: string;
    customerName: string;
    customerPhone: string;
    customerAddress?: string | null;
    subtotal: number;
    totalAmount: number;
    depositAmount: number;
    depositPaymentMode: PaymentMode;
    deliveryDate: string | null;
    notes: string | null;
    discountType: 'PERCENT' | 'FIXED';
    discountValue: number;
    discountAmount: number;
    deliveryFee: number;
    isGst: boolean;
    gstPercentage: number;
    gstAmount: number;
    items: {
      snapshot_name: string;
      snapshot_desc: string | null;
      snapshot_price: number;
      quantity: number;
    }[];
  }): Promise<{ advanceOrderId: string }> {
    await this.ensureAdvanceSchema();
    await ensurePaymentSchema();
    const customer = await this.upsertCustomer(
      payload.customerName,
      payload.customerPhone,
      payload.customerAddress,
    );

    await sql`
      INSERT INTO advance_orders (
        id, customer_id, status, subtotal, total_amount, deposit_amount,
        deposit_payment_mode, delivery_date, notes,
        discount_type, discount_value, discount_amount, delivery_fee,
        is_gst, gst_percentage, gst_amount
      ) VALUES (
        ${payload.advanceOrderId}, ${customer.id}, 'PENDING',
        ${payload.subtotal}, ${payload.totalAmount}, ${payload.depositAmount},
        ${payload.depositPaymentMode}, ${payload.deliveryDate}, ${payload.notes},
        ${payload.discountType}, ${payload.discountValue}, ${payload.discountAmount},
        ${payload.deliveryFee}, ${payload.isGst},
        ${payload.isGst ? payload.gstPercentage : 0}, ${payload.isGst ? payload.gstAmount : 0}
      )
    `;

    await Promise.all(
      payload.items.map((it) =>
        sql`
          INSERT INTO advance_order_items (
            id, advance_order_id, snapshot_name, snapshot_desc, snapshot_price, quantity
          ) VALUES (
            ${uid()}, ${payload.advanceOrderId},
            ${it.snapshot_name}, ${it.snapshot_desc}, ${it.snapshot_price}, ${it.quantity}
          )
        `,
      ),
    );

    return { advanceOrderId: payload.advanceOrderId };
  },

  async updateAdvanceOrderStatus(id: string, status: AdvanceOrderStatus): Promise<void> {
    await sql`UPDATE advance_orders SET status = ${status} WHERE id = ${id}`;
  },

  async updateAdvanceDeliveryDate(id: string, date: string | null): Promise<void> {
    await sql`UPDATE advance_orders SET delivery_date = ${date} WHERE id = ${id}`;
  },

  async cancelAdvanceOrder(id: string): Promise<void> {
    await sql`
      UPDATE advance_orders
      SET status = 'CANCELLED', cancelled_at = now()
      WHERE id = ${id}
    `;
  },

  async deleteAdvanceOrder(id: string): Promise<void> {
    await sql`DELETE FROM advance_orders WHERE id = ${id}`;
  },

  // Collect the remaining balance and turn the hold into a real invoice.
  // Reuses submitOrder for revenue recognition.
  async finalizeAdvanceOrder(payload: {
    advanceOrderId: string;
    invoiceId: string;
    isGst: boolean;
    gstPercentage: number;
    discountType: 'PERCENT' | 'FIXED';
    discountValue: number;
    discountAmount: number;
    deliveryFee: number;
    paymentMode: PaymentMode;
    billDate: string;
  }): Promise<{ orderId: string }> {
    const advance = await this.getAdvanceOrder(payload.advanceOrderId);
    if (!advance) throw new Error('Advance order not found');
    if (advance.status === 'COMPLETED') throw new Error('Advance order already finalized');
    if (advance.status === 'CANCELLED') throw new Error('Advance order was cancelled');

    // Rebuild cart from the stored snapshot items. NUMERIC columns come back as
    // strings, so coerce them before they reach the total math.
    const cart: CartItem[] = advance.items.map((it) => ({
      id: it.id,
      name: it.snapshot_name,
      desc: it.snapshot_desc || '',
      price: Number(it.snapshot_price),
      qty: Number(it.quantity) || 0,
    }));

    // The invoice keeps the discount, GST and delivery agreed at booking. A
    // discount given when the balance is collected comes off the amount payable,
    // so it is converted to the taxable value it removes: with GST added on top,
    // a reduction of x in the taxable value lowers the total by x × (1 + GST%).
    const booked = advanceCharges(advance);
    const rawSubtotal = cart.reduce((acc, i) => acc + i.price * i.qty, 0);
    const balanceDue = Math.max(0, booked.total - (Number(advance.deposit_amount) || 0));
    const balanceDiscount = Math.min(Math.max(0, payload.discountAmount), balanceDue);
    const gstRate = booked.isGst ? booked.gstPercentage : 0;
    const totalDiscount = round2(booked.discountAmount + balanceDiscount / (1 + gstRate / 100));
    const taxableValue = Math.max(0, rawSubtotal - totalDiscount);
    const gstAmount = round2(taxableValue * (gstRate / 100));
    const grandTotal = round2(taxableValue + gstAmount + booked.deliveryFee);
    // Only the booking discount was a percentage; once a balance discount is
    // added on top, the combined discount is recorded as a fixed amount.
    const discountIsPercent = balanceDiscount === 0 && booked.discountType === 'PERCENT';

    const { orderId } = await this.submitOrder({
      orderId: payload.invoiceId,
      customerName: advance.customer_name,
      customerPhone: advance.customer_phone,
      customerAddress: advance.customer_address,
      source: 'OFFLINE',
      isGst: booked.isGst,
      billDate: payload.billDate,
      items: cart,
      discountType: discountIsPercent ? 'PERCENT' : 'FIXED',
      discountValue: discountIsPercent ? booked.discountValue : totalDiscount,
      discountAmount: totalDiscount,
      gstPercentage: gstRate,
      gstAmount,
      deliveryFee: booked.deliveryFee,
      grandTotal,
      cashReceived: grandTotal,
      paymentMode: payload.paymentMode,
    });

    await sql`
      UPDATE advance_orders
      SET status = 'COMPLETED', finalized_order_id = ${orderId}, finalized_at = now()
      WHERE id = ${payload.advanceOrderId}
    `;

    return { orderId };
  },

  // STAFF LOGINS
  async addStaff(name: string): Promise<void> {
    await ensureSchema();
    await sql`INSERT INTO staff (id, name) VALUES (${uid()}, ${name})`;
  },

  async deleteStaff(id: string): Promise<void> {
    await ensureSchema();
    await sql`DELETE FROM staff WHERE id = ${id}`;
  },
};
