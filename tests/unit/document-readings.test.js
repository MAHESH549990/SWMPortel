import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import { configureTestEnvironment } from '../helpers/env.js';
import { pageText } from '../../frontend/src/document-reader.js';
configureTestEnvironment();
const { readingSchema }=await import('../../backend/src/routes/document-readings.js');
const { pool }=await import('../../backend/src/db/pool.js');
after(()=>pool.end());

test('PDF text preserves lines, skips non-text markers and marks incomplete extraction',()=>{
  assert.deepEqual(pageText([{str:'Consent'},{str:'order',hasEOL:true},{type:'endMarkedContent'},{str:'31 March'}]),
    {text:'Consent order\n31 March',partial:false});
  assert.deepEqual(pageText([]),{text:'',partial:false});
  assert.deepEqual(pageText([{str:'x'.repeat(24000)}]),{text:'x'.repeat(24000),partial:false});
  const large=pageText([{str:'y'.repeat(24001)}]);
  assert.equal(large.text.length,24000);
  assert.equal(large.partial,true);
});

test('Review text cannot change ownership, status, validity, source files or actor',()=>{
  const valid={checked:true,method:'pdf',page:1,baseVersion:0,text:'Sample text'};
  for (const method of ['manual','unreadable','pdf','ocr']) assert.ok(readingSchema.safeParse({...valid,method}).success);
  for (const change of [{checked:false},{page:0},{page:1.2},{page:10000},{baseVersion:-1},{text:'  '},
    {text:'x'.repeat(24001)},{text:'abc\0x'},{method:'auto'},{status:'approved'},{owner:1},{actor:1},
    {storage_key:'test.txt'},{validUntil:'2035-01-01'}]) {
    assert.equal(readingSchema.safeParse({...valid,...change}).success,false);
  }
});
