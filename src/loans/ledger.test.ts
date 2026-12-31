// @vitest-environment node
import {expect, test} from 'vitest';
import {
  choices,
  euros,
  extend,
  sign,
  verifyReceipt,
  type Receipt,
} from './ledger';

async function participant() {
  const keys = await crypto.subtle.generateKey(
    {name: 'ECDSA', namedCurve: 'P-256'},
    false,
    ['sign', 'verify'],
  );
  return {
    key: keys.privateKey,
    publicKey: Buffer.from(
      await crypto.subtle.exportKey('raw', keys.publicKey),
    ).toString('base64'),
  };
}

test('amounts use exact cents and reject rounding', () => {
  expect(euros('10,01')).toBe(1001);
  expect(() => euros('1.001')).toThrow();
  expect(() => euros('0')).toThrow();
});

test('both parties must act in order and preserve signed terms', async () => {
  const a = await participant();
  const b = await participant();
  const start: Receipt = {
    format: 'klikeraj-loan-v1',
    id: crypto.randomUUID(),
    borrower: 'Ana',
    lender: 'Ivan',
    subject: 'EUR',
    cents: 1000,
    due: '',
    events: [],
  };
  const request = await sign(start, 'request', a);
  expect(choices(request, a.publicKey)).toEqual([]);
  const accepted = await sign(request, 'approve', b);
  const sent = await sign(accepted, 'sent', b);
  await expect(sign(sent, 'received', b)).rejects.toThrow();
  const received = await sign(sent, 'received', a);
  expect(await verifyReceipt(JSON.stringify(received))).toEqual(received);
  await expect(
    verifyReceipt(JSON.stringify({...received, cents: 2000})),
  ).rejects.toThrow();
  expect(() => extend([received], sent, a.publicKey)).toThrow();
});
