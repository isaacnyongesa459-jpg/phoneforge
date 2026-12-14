const ExcelJS = require('exceljs');
const { ValidationError } = require('./numberGenerator');

const FORMATS = Object.freeze({
  txt: {
    extension: 'txt',
    mimeType: 'text/plain; charset=utf-8',
    label: 'TXT',
  },
  csv: {
    extension: 'csv',
    mimeType: 'text/csv; charset=utf-8',
    label: 'CSV',
  },
  xlsx: {
    extension: 'xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    label: 'Excel (.xlsx)',
  },
});

function validateFormat(value) {
  const format = value === undefined || value === null || value === '' ? 'txt' : String(value).toLowerCase();
  if (!Object.hasOwn(FORMATS, format)) {
    throw new ValidationError('Choose TXT, CSV, or Excel (.xlsx) as the file format.', 'format');
  }
  return format;
}

function csvCell(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

async function buildFile(numbers, formatValue) {
  const format = validateFormat(formatValue);
  const details = FORMATS[format];
  let buffer;

  if (format === 'txt') {
    buffer = Buffer.from(numbers.join('\n'), 'utf8');
  } else if (format === 'csv') {
    const rows = ['phone_number', ...numbers.map(csvCell)];
    buffer = Buffer.from(rows.join('\r\n'), 'utf8');
  } else {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Phone Numbers');
    sheet.columns = [{ header: 'phone_number', key: 'phone_number', width: 24, style: { numFmt: '@' } }];
    for (const number of numbers) {
      const row = sheet.addRow({ phone_number: String(number) });
      row.getCell(1).numFmt = '@';
    }
    buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  }

  return {
    format,
    extension: details.extension,
    mimeType: details.mimeType,
    buffer,
  };
}

module.exports = { FORMATS, buildFile, validateFormat };
