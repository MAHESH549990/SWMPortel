import sharp from 'sharp';

// Minimal two-page fixture with a text layer so we can assert ordered page extraction.
function permit() {
  const stream=label=>{
    const instructions='BT /F1 22 Tf 36 230 Td ('+label+') Tj ET\n';
    return '<< /Length '+instructions.length+' >>\nstream\n'+instructions+'endstream';
  };
  const page=content=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 320] /Resources << /Font << /F1 3 0 R >> >> /Contents '+content+' 0 R >>';
  const blocks=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    page(5),stream('SAMPLE PERMIT'),page(7),stream('SAMPLE SECOND PAGE'),
  ];
  let data='%PDF-1.4\n';
  const offsets=[];
  for (const block of blocks) {
    offsets.push(data.length);
    data+=offsets.length+' 0 obj\n'+block+'\nendobj\n';
  }
  const start=data.length;
  data+='xref\n0 8\n0000000000 65535 f \n';
  for (const offset of offsets) data+=String(offset).padStart(10,'0')+' 00000 n \n';
  return Buffer.from(data+'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
}

export async function addReaderFixtures(client,metadata) {
  const png=await sharp(Buffer.from(`<svg width="1000" height="340" xmlns="http://www.w3.org/2000/svg">
    <rect width="1000" height="340" fill="#fff"/>
    <text x="80" y="188" font-family="Arial,sans-serif" font-size="84" fill="black">WASTE PERMIT</text>
  </svg>`)).png().toBuffer();
  for (const [documentName,bytes,mime] of [
    ['Private PDF example',permit(),'application/pdf'],
    ['Private scan example',png,'image/png'],
    ['Manual review example',await sharp({create:{width:240,height:160,channels:3,background:'#ffffff'}}).png().toBuffer(),'image/png'],
  ]) {
    const tags=metadata({documentName,documentType:documentName+' type',validFrom:null,validUntil:null});
    await client('clients/me/statutory-documents','POST',bytes,201,{...tags,'content-type':mime});
  }
}

export async function checkReader(page,role,checkLayout) {
  const dialog=page.getByRole('dialog',{name:'Private document preview'});
  const manual=page.locator('.statutory-card').filter({hasText:'Manual review example'});
  await manual.getByRole('button',{name:'Preview',exact:true}).click();
  if (role==='admin') {
    await dialog.getByText(/No embedded text/).waitFor();
    await dialog.getByLabel('Source or review status').selectOption('unreadable');
    await dialog.getByLabel('Reason for manual review').fill('Please provide a clearer original.');
    await dialog.getByLabel('I checked this page').check();
    await dialog.getByRole('button',{name:'Flag for review'}).click();
    await dialog.getByText(/Page flagged/).waitFor();
    await checkLayout(page,'unreadable scan decision');
    await dialog.getByRole('button',{name:'Close'}).click();
    await manual.getByLabel('Review note').fill('Upload a readable scan.');
    await manual.getByRole('button',{name:'Request changes'}).click();
    await manual.waitFor({state:'detached'});
  } else {
    await dialog.locator('pre').filter({hasText:'Please provide a clearer original.'}).waitFor();
    await dialog.getByRole('button',{name:'Close'}).click();
  }
  for (const [name,kind] of [['Private PDF example','PDF'],['Private scan example','scan']]) {
    const card=page.locator('.statutory-card').filter({hasText:name});
    await card.getByRole('button',{name:'Preview',exact:true}).click();
    await dialog.locator('canvas:visible').waitFor({timeout:15000});
    const source=dialog.locator('.reader-notes');
    if (kind==='PDF') {
      if (role==='admin') await source.locator('strong').filter({hasText:/^PDF text$/}).waitFor();
      else await source.getByText(/PDF text · Saved v1/).waitFor();
      await dialog.getByRole('button',{name:'Next'}).click();
      await dialog.getByText('Page 2 of 2').waitFor();
      await source.locator('strong').filter({hasText:/^PDF text$/}).waitFor();
      if (role==='admin') {
        await page.waitForFunction(()=>document.querySelector('.reader-notes textarea')?.value.includes('SAMPLE SECOND PAGE'));
      } else await source.getByText('SAMPLE SECOND PAGE').waitFor();
      await dialog.getByRole('button',{name:'Previous'}).click();
      await dialog.getByText('Page 1 of 2').waitFor();
    } else if (role==='admin') {
      await source.getByRole('button',{name:'Read English scan'}).click();
      await source.locator('strong').filter({hasText:/^English OCR$/}).waitFor({timeout:40000});
    }
    const expected=kind==='PDF'?/SAMPLE PERMIT/:/WASTE PERMIT/i;
    if (role==='admin') {
      const input=source.getByLabel('Page text');
      await input.waitFor();
      if (!expected.test(await input.inputValue())) throw new Error('Unexpected '+kind+' text');
      await source.getByLabel('I compared this text').check();
      await source.getByRole('button',{name:'Save checked text'}).click();
      await source.getByText(/Checked text saved/).waitFor();
    } else {
      await source.locator('pre').filter({hasText:expected}).waitFor();
      if (await source.locator('textarea').count()) throw new Error('Client can edit reviewed text');
    }
    await checkLayout(page,role+' private '+kind);
    await dialog.getByRole('button',{name:'Close'}).click();
    if (role==='admin') {
      await card.getByLabel('I checked the validity dates').check();
      await card.getByRole('button',{name:'Approve document'}).click();
      await card.waitFor({state:'detached'});
    }
    console.log(role,kind,'preview and reviewed text passed');
  }
}
