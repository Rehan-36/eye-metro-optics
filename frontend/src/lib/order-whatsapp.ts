import { SHOWROOM_PHONE } from '@/lib/showroom-contact';

type OrderRecord = Record<string, unknown>;

export interface MetroOpticsWhatsAppOrder {
  id?: unknown;
  orderId?: unknown;
  orderCode?: unknown;
  customerName?: unknown;
  customerPhone?: unknown;
  items?: unknown;
  productName?: unknown;
  name?: unknown;
  frameCode?: unknown;
  contactLensCode?: unknown;
  sku?: unknown;
  productCategory?: unknown;
  category?: unknown;
  quantity?: unknown;
  priceInr?: unknown;
  frameOnlyPriceInr?: unknown;
  totalAmount?: unknown;
  totalInr?: unknown;
  grandTotal?: unknown;
  lensPlan?: unknown;
  lensesIncluded?: unknown;
  contactLensGroup?: unknown;
  contactLensSubType?: unknown;
  lensOption?: unknown;
  lensType?: unknown;
  lensOptions?: unknown;
  prescriptionOptions?: unknown;
  options?: unknown;
  fulfillmentType?: unknown;
  handoverMethod?: unknown;
  deliveryMethod?: unknown;
  fulfilmentMethod?: unknown;
  paymentMethod?: unknown;
  deliveryAddress?: unknown;
  landmark?: unknown;
  pickupAddress?: unknown;
}

function asRecord(value: unknown): OrderRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as OrderRecord
    : null;
}

function textValue(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function numericValue(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatInr(value: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(value);
}

function buildItemLines(order: MetroOpticsWhatsAppOrder, items: OrderRecord[]): string[] {
  const sourceItems = items.length ? items : [order as OrderRecord];
  return sourceItems.flatMap((item, index) => {
    const name = textValue(item.name, item.productName, order.productName, order.name);
    const code = textValue(
      item.frameCode,
      item.contactLensCode,
      item.sku,
      order.frameCode,
      order.contactLensCode,
      order.sku,
    );
    const category = textValue(item.category, item.productCategory, order.productCategory, order.category);
    const quantity = numericValue(item.quantity ?? order.quantity);
    const unitPrice = numericValue(
      item.unitPriceInr ?? item.priceInr ?? order.frameOnlyPriceInr ?? order.priceInr,
    );
    const details = [
      name || code || category ? `Item ${index + 1}: ${name || category || 'Optical item'}` : '',
      code ? `SKU: ${code}` : '',
      category ? `Category: ${category}` : '',
      quantity !== null && quantity > 0 ? `Qty: ${quantity}` : '',
      unitPrice !== null ? `Unit price: ${formatInr(unitPrice)}` : '',
    ].filter(Boolean);
    return details.length ? [details.join(' · ')] : [];
  });
}

function orderTotal(order: MetroOpticsWhatsAppOrder, items: OrderRecord[]): number | null {
  const recordedTotal = numericValue(order.totalAmount ?? order.totalInr ?? order.grandTotal);
  if (recordedTotal !== null) return recordedTotal;

  const itemTotals = items.map((item) => {
    const total = numericValue(item.totalInr ?? item.totalAmount);
    if (total !== null) return total;
    const price = numericValue(item.unitPriceInr ?? item.priceInr);
    const quantity = numericValue(item.quantity);
    return price !== null && quantity !== null ? price * quantity : null;
  });
  if (itemTotals.length && itemTotals.every((total): total is number => total !== null)) {
    return itemTotals.reduce((sum, total) => sum + total, 0);
  }

  const unitPrice = numericValue(order.frameOnlyPriceInr ?? order.priceInr);
  const quantity = numericValue(order.quantity);
  return unitPrice !== null && quantity !== null ? unitPrice * quantity : null;
}

function readableOption(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map((option) => textValue(option).replace(/_/g, ' ')).filter(Boolean).join(', ');
  }
  return textValue(value).replace(/_/g, ' ');
}

export function buildMetroOpticsWhatsAppUrl(order: MetroOpticsWhatsAppOrder): string {
  const items = Array.isArray(order.items)
    ? order.items.map(asRecord).filter((item): item is OrderRecord => item !== null)
    : [];
  const itemLines = buildItemLines(order, items);
  const firstItem = items[0] ?? {};
  const options = [
    order.lensPlan,
    firstItem.lensPlan,
    order.contactLensGroup,
    order.contactLensSubType,
    order.lensOption,
    order.lensType,
    order.lensOptions,
    order.prescriptionOptions,
    order.options,
    firstItem.lensOption,
    firstItem.lensType,
    firstItem.lensOptions,
    firstItem.options,
  ]
    .map(readableOption)
    .filter((value, index, values) => value && values.indexOf(value) === index);
  if (order.lensesIncluded === false && !options.some((value) => /frame only/i.test(value))) {
    options.push('Frame only; prescription lenses not included');
  }

  const handover = readableOption(
    order.fulfillmentType
      ?? order.handoverMethod
      ?? order.deliveryMethod
      ?? order.fulfilmentMethod,
  );
  const total = orderTotal(order, items);
  const lines = [
    'New order — Eye Metro Optics',
    textValue(order.orderCode, order.orderId, order.id) ? `Order ID: ${textValue(order.orderCode, order.orderId, order.id)}` : '',
    textValue(order.customerName) ? `Customer: ${textValue(order.customerName)}` : '',
    textValue(order.customerPhone) ? `Customer phone: ${textValue(order.customerPhone)}` : '',
    itemLines.length ? 'Items:' : '',
    ...itemLines,
    options.length ? `Lens/options: ${options.join(' · ')}` : '',
    total !== null ? `Total: ${formatInr(total)}` : '',
    handover ? `Handover: ${handover}` : '',
    textValue(order.deliveryAddress) ? `Delivery address: ${textValue(order.deliveryAddress)}` : '',
    textValue(order.landmark) ? `Landmark: ${textValue(order.landmark)}` : '',
    textValue(order.pickupAddress) ? `Showroom pickup: ${textValue(order.pickupAddress)}` : '',
    textValue(order.paymentMethod) ? `Payment: ${readableOption(order.paymentMethod)}` : '',
    'Showroom: Eye Metro Optics, Govandi, Mumbai',
  ].filter(Boolean);
  const message = lines.join('\n');
  const adminNumber = SHOWROOM_PHONE.replace(/\D/g, '') || '918104986182';
  return `https://wa.me/${adminNumber}?text=${encodeURIComponent(message)}`;
}
