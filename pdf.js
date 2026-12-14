// language: JavaScript, file: lib/pdf.js
import puppeteer from 'puppeteer';
import { config } from '../config.js';

let browser = null;
let processedCount = 0;

async function getBrowser() {
  if (!browser) {
    browser = await puppeteer.launch({
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote'
      ],
      headless: "new",
      protocolTimeout: 120000, // 2-minute timeout for protocol
      timeout: 120000          // 2-minute timeout for browser launch
    });
  }
  return browser;
}

export async function renderPdf(html) {
  const b = await getBrowser();
  const page = await b.newPage();
  
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (['image', 'font', 'media'].includes(req.resourceType())) {
      req.abort();
    } else {
      req.continue();
    }
  });

  try {
    await page.setContent(html, { waitUntil: 'load', timeout: 60000 });
    const buf = await page.pdf({
      format: config.pdf.format,
      printBackground: true,
      margin: config.pdf.margin,
      pdfVersion: '1.4',
    });
    
    await page.close();
    processedCount++;

    // Restart browser every 100 PDFs to free memory
    if (processedCount % 100 === 0) {
      console.log('\n[System] Restarting PDF engine to free memory...');
      if (browser) {
        await browser.close();
        browser = null;
      }
    }

    return Buffer.from(buf);
  } catch (err) {
    if (page) await page.close();
    throw err;
  }
}

export async function closeBrowser() {
  if (browser) { await browser.close(); browser = null; }
}