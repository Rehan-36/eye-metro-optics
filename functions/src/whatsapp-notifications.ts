import {
  FieldValue,
  Timestamp,
  getFirestore,
  type DocumentReference,
  type DocumentSnapshot,
} from 'firebase-admin/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';

type OrderData = Record<string, unknown>;
type NotificationKind = 'ORDER_PLACED' | 'STATUS_UPDATE';

export const whatsappAccessToken = defineSecret('WHATSAPP_ACCESS_TOKEN');
const phoneNumberId = defineString('WHATSAPP_PHONE_NUMBER_ID', { default: '' });
const graphApiVersion = defineString('WHATSAPP_GRAPH_API_VERSION', { default: 'v21.0' });
const orderTemplateName = defineString('WHATSAPP_ORDER_TEMPLATE_NAME', { default: '' });
const statusTemplateName = defineString('WHATSAPP_STATUS_TEMPLATE_NAME', { default: '' });
const templateLanguage = defineString('WHATSAPP_TEMPLATE_LANGUAGE', { default: 'en' });
const MAX_ATTEMPTS = 3;
const SENDING_LEASE_MS = 5 * 60 * 1000;
type WhatsAppLanguage = 'en' | 'hi' | 'ur';

const orderCopy: Record<WhatsAppLanguage, {
  category: string;
  sku: string;
  unitPrice: string;
  total: string;
  customerPhone: string;
  pickup: string;
  delivery: string;
  address: string;
  landmark: string;
  lensReminder: string;
  statuses: Record<string, string>;
}> = {
  en: {
    category: 'Category',
    sku: 'SKU',
    unitPrice: 'Unit price',
    total: 'Total',
    customerPhone: 'Customer phone',
    pickup: 'Showroom pickup',
    delivery: 'Local home delivery',
    address: 'Address',
    landmark: 'Landmark',
    lensReminder: 'Power or prescription lenses require a showroom visit or contact with our optical team.',
    statuses: {
      CANCELLED: 'Cancelled',
      DELIVERED: 'Delivered',
      COLLECTED: 'Collected from the showroom',
      OUT_FOR_DELIVERY: 'Out for delivery',
      READY_FOR_PICKUP: 'Ready for showroom pickup',
      PREPARING: 'Being prepared',
      PACKED: 'Packed and ready for handover',
      CONFIRMED: 'Confirmed',
      ORDER_PLACED: 'Order placed',
      UPDATED: 'Status updated',
    },
  },
  hi: {
    category: 'श्रेणी',
    sku: 'SKU',
    unitPrice: 'प्रति फ्रेम कीमत',
    total: 'कुल',
    customerPhone: 'ग्राहक का फोन',
    pickup: 'शोरूम से प्राप्त करें',
    delivery: 'स्थानीय होम डिलीवरी',
    address: 'पता',
    landmark: 'पास का स्थान',
    lensReminder: 'पावर या प्रिस्क्रिप्शन लेंस के लिए शोरूम आएं या हमारी ऑप्टिकल टीम से संपर्क करें।',
    statuses: {
      CANCELLED: 'रद्द किया गया',
      DELIVERED: 'डिलीवर किया गया',
      COLLECTED: 'शोरूम से प्राप्त किया गया',
      OUT_FOR_DELIVERY: 'डिलीवरी के लिए भेज दिया गया',
      READY_FOR_PICKUP: 'शोरूम से लेने के लिए तैयार',
      PREPARING: 'तैयार किया जा रहा है',
      PACKED: 'पैक होकर हैंडओवर के लिए तैयार',
      CONFIRMED: 'पुष्टि हो गई',
      ORDER_PLACED: 'ऑर्डर प्राप्त हुआ',
      UPDATED: 'स्थिति अपडेट की गई',
    },
  },
  ur: {
    category: 'قسم',
    sku: 'SKU',
    unitPrice: 'فی فریم قیمت',
    total: 'کل',
    customerPhone: 'گاہک کا فون',
    pickup: 'شوروم سے وصولی',
    delivery: 'مقامی ہوم ڈیلیوری',
    address: 'پتہ',
    landmark: 'قریبی مقام',
    lensReminder: 'پاور یا نسخے کے لینز کے لیے شوروم تشریف لائیں یا ہماری آپٹیکل ٹیم سے رابطہ کریں۔',
    statuses: {
      CANCELLED: 'منسوخ',
      DELIVERED: 'ڈیلیور کر دیا گیا',
      COLLECTED: 'شوروم سے وصول کیا گیا',
      OUT_FOR_DELIVERY: 'ڈیلیوری کے لیے روانہ',
      READY_FOR_PICKUP: 'شوروم سے وصولی کے لیے تیار',
      PREPARING: 'تیار کیا جا رہا ہے',
      PACKED: 'پیک ہو کر ہینڈ اوور کے لیے تیار',
      CONFIRMED: 'تصدیق ہو گئی',
      ORDER_PLACED: 'آرڈر موصول ہو گیا',
      UPDATED: 'اسٹیٹس اپڈیٹ ہو گیا',
    },
  },
};

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function orderLines(order: OrderData): OrderData[] {
  if (!Array.isArray(order.items)) return [];
  return order.items.filter(
    (item): item is OrderData => typeof item === 'object' && item !== null && !Array.isArray(item),
  );
}

function languageForOrder(order: OrderData): WhatsAppLanguage {
  const language = text(order.whatsappLanguage).toLowerCase();
  return language === 'hi' || language === 'ur' ? language : 'en';
}

function frameSummary(order: OrderData, language: WhatsAppLanguage): string {
  const firstLine = orderLines(order)[0] ?? {};
  const name = text(firstLine.name ?? firstLine.productName ?? order.productName, 'Eyewear frame');
  const code = text(firstLine.frameCode ?? firstLine.contactLensCode ?? order.frameCode ?? order.contactLensCode);
  const category = text(firstLine.category ?? order.productCategory ?? order.categoryName);
  const copy = orderCopy[language];
  return [
    name,
    code ? `${copy.sku} ${code}` : '',
    category ? `${copy.category} ${category}` : '',
  ].filter(Boolean).join(' · ');
}

function orderQuantity(order: OrderData): string {
  const firstLine = orderLines(order)[0] ?? {};
  const quantity = Number(firstLine.quantity ?? order.quantity ?? 1);
  return Number.isInteger(quantity) && quantity > 0 ? String(quantity) : '1';
}

function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

function orderPricing(order: OrderData, language: WhatsAppLanguage): string {
  const firstLine = orderLines(order)[0] ?? {};
  const quantity = Number(orderQuantity(order));
  const unitPrice = Number(firstLine.unitPriceInr ?? order.frameOnlyPriceInr ?? order.priceInr ?? 0);
  const total = Number(order.totalAmount ?? order.totalInr ?? unitPrice * quantity);
  const copy = orderCopy[language];
  return `${copy.unitPrice} ${formatInr(unitPrice)} × ${quantity} = ${copy.total} ${formatInr(total)}`;
}

function handoverLabel(order: OrderData): string {
  const method = text(
    order.fulfillmentType ?? order.handoverMethod ?? order.deliveryMethod ?? order.fulfilmentMethod,
  ).toUpperCase();
  return method.includes('HOME_DELIVERY') ? 'Local Home Delivery' : 'Showroom Pickup';
}

function handoverDetails(order: OrderData, language: WhatsAppLanguage): string {
  const copy = orderCopy[language];
  const delivery = text(
    order.fulfillmentType ?? order.handoverMethod ?? order.deliveryMethod ?? order.fulfilmentMethod,
  ).toUpperCase().includes('HOME_DELIVERY');
  const details = delivery
    ? [
      copy.delivery,
      text(order.deliveryAddress) ? `${copy.address}: ${text(order.deliveryAddress)}` : '',
      text(order.landmark) ? `${copy.landmark}: ${text(order.landmark)}` : '',
    ]
    : [
      copy.pickup,
      text(order.pickupAddress),
      text(order.pickupHours),
    ];
  const phone = text(order.customerPhone);
  if (phone) details.push(`${copy.customerPhone}: ${phone}`);
  return details.filter(Boolean).join(' · ');
}

function statusLabel(statusValue: unknown, order: OrderData, language: WhatsAppLanguage): string {
  const status = text(statusValue).toUpperCase().replace(/[\s-]+/g, '_');
  const statuses = orderCopy[language].statuses;
  if (['CANCELLED', 'CANCELED'].includes(status)) return statuses.CANCELLED;
  if (['DELIVERED', 'COMPLETED'].includes(status)) return statuses.DELIVERED;
  if (['COLLECTED', 'PICKED_UP'].includes(status)) return statuses.COLLECTED;
  if (status === 'OUT_FOR_DELIVERY') return statuses.OUT_FOR_DELIVERY;
  if (['READY_FOR_PICKUP', 'READY_FOR_HANDOVER', 'READY_FOR_SHOWROOM_PICKUP'].includes(status)) {
    return statuses.READY_FOR_PICKUP;
  }
  if (status === 'READY_OR_OUT') {
    return handoverLabel(order) === 'Local Home Delivery' ? statuses.OUT_FOR_DELIVERY : statuses.READY_FOR_PICKUP;
  }
  if (['PREPARING', 'PROCESSING'].includes(status)) return statuses.PREPARING;
  if (status === 'PACKED') return statuses.PACKED;
  if (status === 'CONFIRMED') return statuses.CONFIRMED;
  if (['ORDER_PLACED', 'PENDING'].includes(status)) return statuses.ORDER_PLACED;
  return status ? status.replace(/_/g, ' ').toLowerCase() : statuses.UPDATED;
}

export function buildOrderTemplateParameters(order: OrderData, orderId: string): string[] {
  const language = languageForOrder(order);
  const copy = orderCopy[language];
  return [
    text(order.customerName, 'Customer'),
    text(order.orderCode, `EMO-${orderId.slice(0, 8).toUpperCase()}`),
    frameSummary(order, language),
    orderQuantity(order),
    orderPricing(order, language),
    handoverDetails(order, language),
    copy.lensReminder,
  ];
}

export function buildStatusTemplateParameters(order: OrderData, orderId: string): string[] {
  const language = languageForOrder(order);
  const copy = orderCopy[language];
  return [
    text(order.customerName, 'Customer'),
    text(order.orderCode, `EMO-${orderId.slice(0, 8).toUpperCase()}`),
    statusLabel(order.status, order, language),
    frameSummary(order, language),
    orderQuantity(order),
    orderPricing(order, language),
    handoverDetails(order, language),
    copy.lensReminder,
  ];
}

export function normalizeWhatsAppPhone(value: unknown): string {
  const digits = text(value).replace(/\D/g, '');
  const national = digits.startsWith('0091') && digits.length === 14
    ? digits.slice(4)
    : digits.startsWith('91') && digits.length === 12
      ? digits.slice(2)
      : digits;
  return /^[6-9]\d{9}$/.test(national) ? `91${national}` : '';
}

function notificationPhone(order: OrderData): string {
  return normalizeWhatsAppPhone(order.customerPhone);
}

function notificationSummaryField(kind: NotificationKind): string {
  return kind === 'ORDER_PLACED' ? 'whatsappOrderNotification' : 'whatsappStatusNotification';
}

async function updateNotificationSummary(
  orderRef: DocumentReference,
  kind: NotificationKind,
  status: 'SENDING' | 'SENT' | 'FAILED' | 'SKIPPED',
  errorCode: string | null = null,
): Promise<void> {
  const timestamp = FieldValue.serverTimestamp();
  const normalizedStatus = status.toLowerCase();
  await orderRef.set({
    [notificationSummaryField(kind)]: {
      status: normalizedStatus,
      errorCode: status === 'SENT' ? null : errorCode,
      timestamp,
      updatedAt: timestamp,
      ...(status === 'SENT' ? { sentAt: timestamp } : {}),
      ...(status === 'FAILED' ? { failedAt: timestamp } : {}),
    },
    whatsappNotificationStatus: normalizedStatus,
    whatsappNotificationAt: timestamp,
    whatsappNotificationKind: kind,
    whatsappNotificationErrorCode: status === 'SENT' ? null : errorCode,
  }, { merge: true });
}

async function claimNotification(
  eventRef: DocumentReference,
  kind: NotificationKind,
): Promise<{ claimed: boolean; attempt: number }> {
  return getFirestore().runTransaction(async (transaction) => {
    const snapshot = await transaction.get(eventRef);
    const previous = snapshot.data();
    if (previous?.status === 'SENT') return { claimed: false, attempt: 0 };

    const attempt = Number(previous?.attempt ?? 0);
    const startedAt = previous?.startedAt;
    if (
      previous?.status === 'SENDING'
      && startedAt instanceof Timestamp
      && Date.now() - startedAt.toMillis() < SENDING_LEASE_MS
    ) return { claimed: false, attempt };
    if (attempt >= MAX_ATTEMPTS) return { claimed: false, attempt };

    const nextAttempt = attempt + 1;
    transaction.set(eventRef, {
      kind,
      status: 'SENDING',
      attempt: nextAttempt,
      startedAt: Timestamp.now(),
      updatedAt: FieldValue.serverTimestamp(),
      errorCode: null,
    }, { merge: true });
    return { claimed: true, attempt: nextAttempt };
  });
}

async function finishNotification(
  eventRef: DocumentReference,
  orderRef: DocumentReference,
  kind: NotificationKind,
  attempt: number,
  status: 'SENT' | 'FAILED',
  errorCode: string | null = null,
): Promise<void> {
  await Promise.all([
    eventRef.set({
      kind,
      status,
      attempt,
      errorCode,
      completedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true }),
    updateNotificationSummary(orderRef, kind, status, errorCode),
  ]);
}

function configuredTemplate(kind: NotificationKind): string {
  return kind === 'ORDER_PLACED' ? orderTemplateName.value().trim() : statusTemplateName.value().trim();
}

function notificationConfig(kind: NotificationKind, order: OrderData): {
  apiUrl: string;
  token: string;
  templateName: string;
  language: string;
} | null {
  const token = whatsappAccessToken.value().trim();
  const numberId = phoneNumberId.value().trim();
  const version = graphApiVersion.value().trim();
  const templateName = configuredTemplate(kind);
  const requestedLanguage = text(order.whatsappLanguage).toLowerCase();
  const configuredLanguage = templateLanguage.value().trim();
  const language = requestedLanguage === 'en'
    && /^en(?:_[A-Z]{2})?$/.test(configuredLanguage)
    ? configuredLanguage
    : ['en', 'hi', 'ur'].includes(requestedLanguage)
      ? requestedLanguage
      : configuredLanguage;
  if (
    !token
    || !/^\d+$/.test(numberId)
    || !/^v\d+\.\d+$/.test(version)
    || !/^[a-z0-9_]+$/.test(templateName)
    || !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language)
  ) return null;
  return {
    apiUrl: `https://graph.facebook.com/${version}/${numberId}/messages`,
    token,
    templateName,
    language,
  };
}

async function sendOrderNotification(
  snapshot: DocumentSnapshot,
  eventId: string,
  kind: NotificationKind,
  order: OrderData,
): Promise<void> {
  const orderRef = snapshot.ref;
  if (order.whatsappUpdatesOptIn !== true) {
    await updateNotificationSummary(orderRef, kind, 'SKIPPED', 'NO_CUSTOMER_OPT_IN');
    return;
  }

  const claimed = await claimNotification(
    orderRef.collection('whatsappNotificationEvents').doc(eventId),
    kind,
  );
  if (!claimed.claimed) return;
  const eventRef = orderRef.collection('whatsappNotificationEvents').doc(eventId);
  await updateNotificationSummary(orderRef, kind, 'SENDING');
  const config = notificationConfig(kind, order);
  const to = notificationPhone(order);
  if (!config || !to) {
    const code = !config ? 'WHATSAPP_CONFIGURATION_MISSING' : 'INVALID_CUSTOMER_PHONE';
    await finishNotification(eventRef, orderRef, kind, claimed.attempt, 'FAILED', code);
    return;
  }

  const parameters = kind === 'ORDER_PLACED'
    ? buildOrderTemplateParameters(order, snapshot.id)
    : buildStatusTemplateParameters(order, snapshot.id);
  let response: Response;
  try {
    response = await fetch(config.apiUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'template',
        template: {
          name: config.templateName,
          language: { code: config.language },
          components: [{
            type: 'body',
            parameters: parameters.map((value) => ({ type: 'text', text: value })),
          }],
        },
      }),
    });
  } catch (error) {
    console.error('WhatsApp Cloud API request failed', {
      orderId: snapshot.id,
      kind,
      attempt: claimed.attempt,
      code: error instanceof Error ? error.name : 'NETWORK_ERROR',
    });
    await finishNotification(eventRef, orderRef, kind, claimed.attempt, 'FAILED', 'NETWORK_ERROR');
    if (claimed.attempt < MAX_ATTEMPTS) throw new Error('WhatsApp notification request failed; retrying.');
    return;
  }

  let responseBody: unknown = null;
  try {
    responseBody = await response.json();
  } catch {
    responseBody = null;
  }
  if (!response.ok) {
    const apiError = typeof responseBody === 'object' && responseBody !== null
      ? (responseBody as { error?: { code?: unknown } }).error
      : undefined;
    const code = typeof apiError?.code === 'number' || typeof apiError?.code === 'string'
      ? String(apiError.code)
      : `HTTP_${response.status}`;
    console.error('WhatsApp Cloud API rejected an order notification', {
      orderId: snapshot.id,
      kind,
      attempt: claimed.attempt,
      status: response.status,
      code,
    });
    await finishNotification(eventRef, orderRef, kind, claimed.attempt, 'FAILED', code);
    if ((response.status === 429 || response.status >= 500) && claimed.attempt < MAX_ATTEMPTS) {
      throw new Error('WhatsApp notification service is temporarily unavailable; retrying.');
    }
    return;
  }

  await finishNotification(eventRef, orderRef, kind, claimed.attempt, 'SENT');
}

async function notifyCreatedOrder(snapshot: DocumentSnapshot, eventId: string): Promise<void> {
  const order = snapshot.data();
  if (!order) return;
  await recordStatusHistory(snapshot, eventId, order);
  await sendOrderNotification(snapshot, eventId, 'ORDER_PLACED', order);
}

async function notifyOrderStatusChange(
  snapshot: DocumentSnapshot,
  eventId: string,
  before: OrderData,
  after: OrderData,
): Promise<void> {
  if (before.status === after.status) return;
  await recordStatusHistory(snapshot, eventId, after);
  await sendOrderNotification(snapshot, eventId, 'STATUS_UPDATE', after);
}

async function recordStatusHistory(
  snapshot: DocumentSnapshot,
  eventId: string,
  order: OrderData,
): Promise<void> {
  await snapshot.ref.collection('statusHistory').doc(eventId).set({
    status: text(order.status, 'ORDER_PLACED'),
    label: statusLabel(order.status, order, languageForOrder(order)),
    note: text(order.statusNote ?? order.cancelReason),
    createdAt: order.statusUpdatedAt ?? order.createdAt ?? FieldValue.serverTimestamp(),
  }, { merge: true });
}

export async function resendWhatsAppOrderUpdate(
  snapshot: DocumentSnapshot,
): Promise<{ status: string; errorCode: string | null }> {
  const order = snapshot.data();
  if (!order) throw new Error('Order record was not found.');
  if (order.whatsappUpdatesOptIn !== true) {
    throw new Error('The customer has not opted in to WhatsApp order updates.');
  }

  const eventId = `manual-${snapshot.ref.collection('whatsappNotificationEvents').doc().id}`;
  await sendOrderNotification(snapshot, eventId, 'STATUS_UPDATE', order);
  const updatedOrder = await snapshot.ref.get();
  const summary = updatedOrder.get('whatsappStatusNotification');
  if (typeof summary !== 'object' || summary === null || Array.isArray(summary)) {
    return { status: 'failed', errorCode: 'DELIVERY_STATUS_UNAVAILABLE' };
  }
  const summaryData = summary as { status?: unknown; errorCode?: unknown };
  return {
    status: typeof summaryData.status === 'string' ? summaryData.status : 'failed',
    errorCode: typeof summaryData.errorCode === 'string' ? summaryData.errorCode : null,
  };
}

const triggerOptions = {
  region: 'asia-south1',
  retry: true,
  secrets: [whatsappAccessToken],
};

export const notifyFrameOnlyOrderCreated = onDocumentCreated(
  { ...triggerOptions, document: 'frameOnlyOrders/{orderId}' },
  async (event) => {
    if (event.data) await notifyCreatedOrder(event.data, event.id);
  },
);

export const notifyFrameOnlyOrderStatusUpdated = onDocumentUpdated(
  { ...triggerOptions, document: 'frameOnlyOrders/{orderId}' },
  async (event) => {
    if (!event.data) return;
    await notifyOrderStatusChange(
      event.data.after,
      event.id,
      event.data.before.data() ?? {},
      event.data.after.data() ?? {},
    );
  },
);

export const notifyLegacyOrderCreated = onDocumentCreated(
  { ...triggerOptions, document: 'orders/{orderId}' },
  async (event) => {
    if (event.data) await notifyCreatedOrder(event.data, event.id);
  },
);

export const notifyLegacyOrderStatusUpdated = onDocumentUpdated(
  { ...triggerOptions, document: 'orders/{orderId}' },
  async (event) => {
    if (!event.data) return;
    await notifyOrderStatusChange(
      event.data.after,
      event.id,
      event.data.before.data() ?? {},
      event.data.after.data() ?? {},
    );
  },
);
