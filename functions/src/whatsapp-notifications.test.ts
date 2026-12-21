import { describe, expect, it } from 'vitest';
import {
  buildOrderTemplateParameters,
  buildStatusTemplateParameters,
  normalizeWhatsAppPhone,
} from './whatsapp-notifications';

const order = {
  customerName: 'Rehan Shaikh',
  customerPhone: '+91 9876543210',
  orderCode: 'EMO-12345678',
  productCategory: 'Sunglasses',
  productName: 'Metro Classic',
  frameCode: 'MO-101',
  frameOnlyPriceInr: 1249,
  quantity: 2,
  totalAmount: 2498,
  fulfillmentType: 'HOME_DELIVERY',
  deliveryAddress: '10 Main Road, Mumbai',
  landmark: 'Near City Mall',
  pickupAddress: 'Eye Metro Optics, Govandi, Mumbai',
  pickupHours: 'Mon-Sun: 10:30 AM - 9:30 PM',
  whatsappLanguage: 'en',
  status: 'OUT_FOR_DELIVERY',
  items: [{
    name: 'Metro Classic',
    frameCode: 'MO-101',
    category: 'Sunglasses',
    quantity: 2,
    unitPriceInr: 1249,
  }],
};

describe('WhatsApp order notification templates', () => {
  it('normalizes valid Indian numbers to the Meta Cloud API recipient format', () => {
    expect(normalizeWhatsAppPhone('9876543210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('+91 98765 43210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('0091-9876543210')).toBe('919876543210');
    expect(normalizeWhatsAppPhone('1234567890')).toBe('');
  });

  it('includes order details, handover, and lens reminder for order placement', () => {
    expect(buildOrderTemplateParameters(order, '12345678')).toEqual([
      'Rehan Shaikh',
      'EMO-12345678',
      'Metro Classic · SKU MO-101 · Category Sunglasses',
      '2',
      'Unit price ₹1,249 × 2 = Total ₹2,498',
      'Local home delivery · Address: 10 Main Road, Mumbai · Landmark: Near City Mall · Customer phone: +91 9876543210',
      'Power or prescription lenses require a showroom visit or contact with our optical team.',
    ]);
  });

  it('localizes automatic order details for Hindi and Urdu', () => {
    const hindi = buildOrderTemplateParameters({ ...order, whatsappLanguage: 'hi' }, '12345678');
    expect(hindi[2]).toContain('श्रेणी Sunglasses');
    expect(hindi[4]).toBe('प्रति फ्रेम कीमत ₹1,249 × 2 = कुल ₹2,498');
    expect(hindi[5]).toContain('स्थानीय होम डिलीवरी');
    expect(hindi[5]).toContain('ग्राहक का फोन: +91 9876543210');
    expect(hindi[6]).toContain('पावर या प्रिस्क्रिप्शन लेंस');

    const urdu = buildOrderTemplateParameters({ ...order, whatsappLanguage: 'ur' }, '12345678');
    expect(urdu[2]).toContain('قسم Sunglasses');
    expect(urdu[4]).toBe('فی فریم قیمت ₹1,249 × 2 = کل ₹2,498');
    expect(urdu[5]).toContain('مقامی ہوم ڈیلیوری');
    expect(urdu[5]).toContain('گاہک کا فون: +91 9876543210');
    expect(urdu[6]).toContain('پاور یا نسخے کے لینز');
  });

  it('uses a customer-friendly status label and collection method for status changes', () => {
    expect(buildStatusTemplateParameters({
      ...order,
      fulfillmentType: 'SHOWROOM_PICKUP',
      status: 'READY_FOR_PICKUP',
    }, '12345678')).toEqual([
      'Rehan Shaikh',
      'EMO-12345678',
      'Ready for showroom pickup',
      'Metro Classic · SKU MO-101 · Category Sunglasses',
      '2',
      'Unit price ₹1,249 × 2 = Total ₹2,498',
      'Showroom pickup · Eye Metro Optics, Govandi, Mumbai · Mon-Sun: 10:30 AM - 9:30 PM · Customer phone: +91 9876543210',
      'Power or prescription lenses require a showroom visit or contact with our optical team.',
    ]);
  });

  it.each([
    ['PREPARING', 'Being prepared'],
    ['PACKED', 'Packed and ready for handover'],
    ['OUT_FOR_DELIVERY', 'Out for delivery'],
    ['DELIVERED', 'Delivered'],
    ['CANCELLED', 'Cancelled'],
  ])('maps %s to a clear status update', (status, expectedLabel) => {
    expect(buildStatusTemplateParameters({ ...order, status }, '12345678')[2]).toBe(expectedLabel);
  });
});
