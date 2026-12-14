import { describe, expect, it } from 'vitest';
import {
  buildOrderTemplateParameters,
  buildStatusTemplateParameters,
  normalizeWhatsAppPhone,
} from './whatsapp-notifications';

const order = {
  customerName: 'Rehan Shaikh',
  orderCode: 'EMO-12345678',
  productName: 'Metro Classic',
  frameCode: 'MO-101',
  quantity: 2,
  totalAmount: 2498,
  fulfillmentType: 'HOME_DELIVERY',
  status: 'OUT_FOR_DELIVERY',
  items: [{
    name: 'Metro Classic',
    frameCode: 'MO-101',
    quantity: 2,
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
      'Metro Classic (MO-101)',
      '2',
      '₹2,498',
      'Local Home Delivery',
      'Power or prescription lenses require a showroom visit or contact with our optical team.',
    ]);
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
      'Metro Classic (MO-101)',
      '2',
      '₹2,498',
      'Showroom Pickup',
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
