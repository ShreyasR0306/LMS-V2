const aliases = {
  customerName: ['customer', 'customername', 'customer_name', 'client', 'clientname', 'client_name'],
  companyName: ['company', 'companyname', 'company_name', 'organization', 'organisation', 'businessname'],
  project: ['project', 'projectname', 'project_name', 'projectid', 'project_id', 'product', 'productname', 'product_name'],
  licensePeriod: ['period', 'licenseperiod', 'license_period', 'licensetype', 'license_type', 'term'],
  licenseDays: ['days', 'duration', 'durationdays', 'duration_days', 'licensedays', 'license_days', 'validity'],
  macAddress: ['mac', 'macaddress', 'mac_address', 'physicaladdress', 'physical_address'],
  systemUuid: ['uuid', 'systemuuid', 'system_uuid', 'machineuuid', 'machine_uuid'],
  motherboardSerial: ['motherboardserial', 'motherboard_serial', 'motherboardserialnumber', 'boardserial', 'board_serial'],
  biosSerial: ['biosserial', 'bios_serial', 'biosserialnumber'],
  diskSerial: ['diskserial', 'disk_serial', 'diskserials', 'disk_serials', 'harddriveserial', 'hard_drive_serial'],
};

const normalizedKey = (value) => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
const aliasesByName = Object.fromEntries(
  Object.entries(aliases).flatMap(([name, keys]) => keys.map((key) => [normalizedKey(key), name])),
);

const addValue = (values, key, value) => {
  if (value === undefined || value === null || typeof value === 'object') return;
  const field = aliasesByName[normalizedKey(key)];
  if (field && String(value).trim()) values[field] = String(value).trim();
};

const addObjectValues = (values, object) => {
  if (!object || typeof object !== 'object') return;
  if (Array.isArray(object)) {
    object.forEach((entry) => addObjectValues(values, entry));
    return;
  }
  for (const [key, value] of Object.entries(object)) {
    if (value && typeof value === 'object') addObjectValues(values, value);
    else addValue(values, key, value);
  }
};

const decodeBase64UrlJson = (value) => {
  try {
    const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(decoded, (character) => character.charCodeAt(0))));
  } catch {
    return null;
  }
};

const parseCsvRows = (text, delimiter) => {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' && quoted && text[index + 1] === '"') {
      cell += '"';
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (character === delimiter && !quoted) {
      row.push(cell.trim());
      cell = '';
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += character;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
};

const parseDelimitedValues = (rows, values, delimiter = ',') => {
  const firstRow = rows[0] || [];
  const mappedHeaders = firstRow.map((header) => aliasesByName[normalizedKey(header)]);
  if (mappedHeaders.some(Boolean) && rows[1]) {
    firstRow.forEach((header, index) => addValue(values, header, rows[1][index]));
    return;
  }
  for (const row of rows) {
    if (row.length >= 2) addValue(values, row[0], row.slice(1).join(delimiter));
  }
};

const parseTextValues = (text, values, isDelimited = false) => {
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  if (isDelimited && lines.length) {
    const firstLine = lines[0];
    const delimiter = [',', ';', '\t'].sort((left, right) => firstLine.split(right).length - firstLine.split(left).length)[0];
    parseDelimitedValues(parseCsvRows(text, delimiter), values, delimiter);
    return;
  }

  const escapedAliases = Object.keys(aliasesByName).sort((left, right) => right.length - left.length)
    .map((alias) => {
      const characters = alias.endsWith('s') ? alias.slice(0, -1) : alias;
      const pattern = characters.split('').map((character) => character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s_-]*');
      return alias.endsWith('s') ? `${pattern}(?:s|\\(s\\))` : pattern;
    })
    .join('|');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const labeledValue = new RegExp(`(?:^|[;|])\\s*(${escapedAliases})\\s*(?::|=|\\s+-\\s+)\\s*(.*?)(?=(?:[;|]\\s*(?:${escapedAliases})\\s*(?::|=|\\s+-\\s+))|$)`, 'gi');
    let match;
    while ((match = labeledValue.exec(line))) {
      const field = aliasesByName[normalizedKey(match[1])];
      const value = field === 'diskSerial' ? match[2].trim().replace(/\.$/, '') : match[2];
      addValue(values, match[1], value);
    }
    if (aliasesByName[normalizedKey(line)] && lines[index + 1]) {
      addValue(values, line, lines[index + 1]);
      index += 1;
    }
  }
};

const getPdfText = async (file) => {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const document = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    pages.push(content.items.map((item) => item.str).join('\n'));
  }
  return pages.join('\n');
};

const getDocxText = async (file) => {
  const mammoth = await import('mammoth');
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return result.value;
};

const getWorkbookRows = async (file) => {
  const exceljs = await import('exceljs');
  const Workbook = exceljs.Workbook || exceljs.default?.Workbook;
  if (!Workbook) throw new Error('Spreadsheet reader is unavailable.');
  const workbook = new Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const rows = [];
  workbook.eachSheet((sheet) => {
    sheet.eachRow({ includeEmpty: false }, (row) => {
      rows.push(row.values.slice(1).map((value) => {
        if (value && typeof value === 'object' && 'text' in value) return value.text;
        if (value && typeof value === 'object' && 'result' in value) return value.result;
        return value === undefined || value === null ? '' : String(value);
      }));
    });
  });
  return rows;
};

const decodeTextFile = async (file) => {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const zeroBytes = bytes.reduce((count, byte) => count + (byte === 0 ? 1 : 0), 0);
  if (bytes.length && zeroBytes / bytes.length > 0.05) {
    throw new Error('This file is binary and has no supported document reader. Try a text-exported copy.');
  }
  let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (text.includes('\uFFFD') && !bytes.includes(0)) {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return text.replace(/^\uFEFF/, '');
};

const stripRtf = (text) => text
  .replace(/\\'[0-9a-f]{2}/gi, (escape) => String.fromCharCode(parseInt(escape.slice(2), 16)))
  .replace(/\\par[d]?/g, '\n')
  .replace(/\\tab/g, '\t')
  .replace(/\\[a-z]+-?\d* ?/gi, '')
  .replace(/[{}]/g, '');

const getTextForFile = async (file, extension) => {
  if (extension === 'pdf') return getPdfText(file);
  if (extension === 'docx') return getDocxText(file);
  if (['xlsx', 'xlsm'].includes(extension)) return { rows: await getWorkbookRows(file) };

  let text = await decodeTextFile(file);
  if (extension === 'rtf') text = stripRtf(text);
  if (['html', 'htm', 'svg'].includes(extension)) {
    const parsed = new DOMParser().parseFromString(text, 'text/html');
    text = parsed.body.textContent || parsed.documentElement.textContent || '';
  }
  return text;
};

const resolveLicensePeriod = (values) => {
  const period = values.licensePeriod?.trim();
  const daysValue = values.licenseDays?.match(/\d+/)?.[0];
  const lowerPeriod = period?.toLowerCase();
  if (lowerPeriod && ['0', '1', '90', '180', '365', '730', 'custom'].includes(lowerPeriod)) {
    return {
      licensePeriod: lowerPeriod,
      ...(lowerPeriod === 'custom' && daysValue ? { customLicenseDays: Number(daysValue) } : {}),
    };
  }
  const namedDays = lowerPeriod?.match(/(\d+)\s*(day|month|year)/);
  const durationDays = daysValue || (namedDays
    ? Number(namedDays[1]) * (namedDays[2] === 'year' ? 365 : namedDays[2] === 'month' ? 30 : 1)
    : null);
  if (lowerPeriod?.includes('lifetime') || durationDays === '0') return { licensePeriod: '0' };
  if (!durationDays) return {};
  const preset = ['1', '90', '180', '365', '730'].find((option) => option === String(Number(durationDays)));
  return preset ? { licensePeriod: preset } : { licensePeriod: 'custom', customLicenseDays: Number(durationDays) };
};

const mapExtractedValues = (values, projects) => {
  const fields = {};
  for (const name of ['customerName', 'companyName', 'macAddress', 'systemUuid', 'motherboardSerial', 'biosSerial', 'diskSerial']) {
    if (values[name]) fields[name] = values[name];
  }

  let projectNotFound = false;
  if (values.project) {
    const wantedProject = values.project.trim().toLowerCase();
    const project = projects.find((item) => (
      String(item.name || '').trim().toLowerCase() === wantedProject
      || String(item.id || item._id || '').trim().toLowerCase() === wantedProject
    ));
    if (project) fields.projectId = project.id || project._id;
    else projectNotFound = true;
  }

  Object.assign(fields, resolveLicensePeriod(values));
  return { fields, projectNotFound, loadedLabels: Object.keys(fields).filter((name) => name !== 'customLicenseDays') };
};

export const readLicenseInputFile = async (file, projects) => {
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  const values = {};
  const content = await getTextForFile(file, extension);
  if (content && typeof content === 'object' && Array.isArray(content.rows)) {
    parseDelimitedValues(content.rows, values, '\t');
  } else {
    const text = String(content || '');
    const isJson = extension === 'json' || /^[\s\uFEFF]*(?:\{|\[)/.test(text);
    if (isJson) {
      try {
        const data = JSON.parse(text);
        addObjectValues(values, data);
        const licenseToken = data?.['License key'] || data?.licenseKey || data?.license_key;
        const token = licenseToken && decodeBase64UrlJson(licenseToken);
        const claims = token?.payload && decodeBase64UrlJson(token.payload);
        addObjectValues(values, claims);
      } catch {
        if (extension === 'json') throw new Error('The selected JSON file is not valid JSON.');
        parseTextValues(text, values);
      }
    } else {
      parseTextValues(text, values, extension === 'csv' || extension === 'tsv');
    }
  }

  const result = mapExtractedValues(values, projects);
  if (!result.loadedLabels.length) {
    throw new Error('No supported license inputs were found in this file. Include labeled fields such as Company Name, Project, MAC Address, and System UUID.');
  }
  return result;
};
