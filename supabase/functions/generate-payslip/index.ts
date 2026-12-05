// Edge Function: generate-payslip (TRD §9, P5.5, E-23)
// Generates a branded PDF payslip using pdf-lib for finalized payroll items.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { PDFDocument, StandardFonts, rgb } from 'https://esm.sh/pdf-lib@1.17.1';

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function twoDigits(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  return `${TENS[Math.floor(n / 10)] ?? ''}${n % 10 ? ` ${ONES[n % 10]}` : ''}`.trim();
}

function indianWords(amountStr: string): string {
  const num = Math.floor(Number(amountStr));
  if (!Number.isFinite(num) || num === 0) return 'Zero Rupees Only';
  const crore = Math.floor(num / 10000000);
  const lakh = Math.floor((num % 10000000) / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const hundred = Math.floor((num % 1000) / 100);
  const rest = num % 100;

  const parts: string[] = [];
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (rest) parts.push(twoDigits(rest));
  return `${parts.join(' ')} Rupees Only`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const authHeader = req.headers.get('Authorization') ?? '';

  if (!supabaseUrl || !anonKey || !authHeader) {
    return new Response(JSON.stringify({ error: 'UNAUTHORIZED' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: meData, error: meErr } = await caller.schema('api').rpc('me');
  const perms = Array.isArray(meData?.permissions) ? (meData.permissions as string[]) : [];
  if (meErr || (!perms.includes('salary.view') && !perms.includes('payroll.read'))) {
    return new Response(JSON.stringify({ error: 'FORBIDDEN' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { payroll_item_id } = (await req.json()) as { payroll_item_id: string };
  const { data: item, error: itemErr } = await caller
    .schema('api')
    .rpc('payroll_preview', { p_item_id: payroll_item_id });

  if (itemErr || !item) {
    return new Response(JSON.stringify({ error: itemErr?.message ?? 'NOT_FOUND' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

  let y = 780;
  page.drawText('SHREEJI ENTERPRISE — PAYSLIP', {
    x: 50,
    y,
    size: 16,
    font: fontBold,
    color: rgb(0.11, 0.1, 0.09),
  });
  y -= 28;
  page.drawText(`Employee: ${item.full_name} (${item.employee_code})`, {
    x: 50,
    y,
    size: 11,
    font: fontReg,
  });
  y -= 18;
  page.drawText(
    `Category: ${item.category} | Payable Days: ${item.payable_days} / ${item.scheduled_days}`,
    { x: 50, y, size: 11, font: fontReg },
  );
  y -= 28;
  page.drawText(`Gross Earnings: INR ${item.gross}`, { x: 50, y, size: 12, font: fontBold });
  y -= 20;
  page.drawText(`Advance Recovery: INR ${item.recovery}`, { x: 50, y, size: 12, font: fontReg });
  y -= 20;
  page.drawText(`Net Payable: INR ${item.net}`, {
    x: 50,
    y,
    size: 14,
    font: fontBold,
    color: rgb(0.11, 0.31, 0.85),
  });
  y -= 22;
  page.drawText(`In Words: ${indianWords(String(item.net))}`, {
    x: 50,
    y,
    size: 10,
    font: fontReg,
  });

  const pdfBytes = await pdfDoc.save();
  return new Response(pdfBytes, {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="payslip-${item.employee_code}.pdf"`,
    },
  });
});
