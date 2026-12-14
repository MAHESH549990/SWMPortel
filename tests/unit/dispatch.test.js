import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { authorizationState, dispatchSchema, reviewVendorSchema, vendorSchema } from '../../backend/src/validators/dispatch.js';

const vendor = {
  facilityId:1,categoryId:3,recipientName:'Test recipient',address:'Sample address',contact:'office@example.invalid',
  pcbNumber:'SAMPLE',validFrom:'2026-01-01',validUntil:'2026-12-31',originalName:'proof.pdf',
};
const record = {
  facilityId:1,categoryId:3,authorizationId:21,requestKey:randomUUID(),vehicle:'TEST-01',
  quantityKg:'1.050',invoice:'INV-3',invoiceDate:vendor.validUntil,slip:'W-3',ewayBill:'E-3',originalName:'dispatch.pdf',
};

test('only the server can set recipient review and signoff fields',()=>{
  assert.ok(vendorSchema.safeParse(vendor).success);
  for (const bad of [{status:'approved'},{reviewedBy:1},{validUntil:'2025-12-31'},{validFrom:'2026-02-29'},{pcbNumber:' '},{address:'bad\nvalue'}]) {
    assert.equal(vendorSchema.safeParse({...vendor,...bad}).success,false);
  }
  assert.ok(reviewVendorSchema.safeParse({decision:'approved',note:'Checked this proof'}).success);
  assert.ok(!reviewVendorSchema.safeParse({decision:'approved',note:'  '}).success);
  assert.ok(!reviewVendorSchema.safeParse({decision:'pending',note:'Changed back'}).success);
});

test('approved proof covers both boundary days and fails closed without audit evidence',()=>{
  const row = {...vendor,status:'approved',proofFileId:1,reviewedBy:4,reviewedAt:new Date(),reviewNote:'Viewed'};
  assert.equal(authorizationState(row,row.validFrom),'approved');
  assert.equal(authorizationState(row,row.validUntil),'approved');
  assert.equal(authorizationState(row,'2027-01-01'),'expired');
  assert.equal(authorizationState(row,'2025-12-31'),'future');
  for (const status of ['pending','rejected','revoked']) {
    assert.equal(authorizationState({...row,status},row.validFrom),status);
  }
  for (const missing of ['proofFileId','reviewedBy','reviewedAt','reviewNote','validFrom','validUntil']) {
    assert.notEqual(authorizationState({...row,[missing]:null},row.validFrom),'approved');
  }
  assert.equal(authorizationState({...row,validFrom:'0000-00-00'},row.validUntil),'unverified');
});

test('dispatch requires complete references and precise positive kg, rejects recipient substitution',()=>{
  assert.ok(dispatchSchema.safeParse(record).success);
  for (const key of Object.keys(record)) assert.ok(!dispatchSchema.safeParse({...record,[key]:undefined}).success);
  for (const quantityKg of ['0','0.000','01','-1','3.1234','1e2','10000000000000',4,undefined]) {
    assert.ok(!dispatchSchema.safeParse({...record,quantityKg}).success);
  }
  for (const bad of [{requestKey:'bad'},{invoiceDate:'2026-02-30'},{counterparty:'Changed'},{pcbNumber:'Other'},{proofFileId:1}]) {
    assert.ok(!dispatchSchema.safeParse({...record,...bad}).success);
  }
});
