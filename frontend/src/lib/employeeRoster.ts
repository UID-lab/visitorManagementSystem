export type RosterRow = { fullName: string; email: string; employeeCode: string; department: string };
const aliases = {
  fullName: ['fullname', 'name', 'employeename'],
  email: ['emailaddress', 'emailid', 'email'],
  employeeCode: ['employeeid', 'employeecode'],
  department: ['department', 'division', 'departmentdivision'],
};
const normal = (value: unknown) => String(value ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();

export const initialPassword = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, '0')).join('');

export function readRosterRows(sheet: unknown[][], branch: { id: string; label: string }): RosterRow[] {
  if (!sheet.length) throw new Error('The file is empty.');
  const [header, ...cells] = sheet;
  const headings = header.map(normal);
  const keys = Object.keys(aliases) as (keyof RosterRow)[];
  const columns = keys.map(key => {
    const matches = headings.flatMap((heading, index) => aliases[key].includes(heading) ? [index] : []);
    if (matches.length > 1) throw new Error(`Multiple columns map to ${aliases[key][0]}.`);
    return matches[0] ?? -1;
  });
  if (columns.includes(-1)) throw new Error('Use the Full name, Email, Employee ID and Department column headers.');
  const branchIndex = headings.findIndex(heading => ['branch', 'branchid', 'branchname'].includes(heading));
  const records: RosterRow[] = [];
  for (const [index, row] of cells.entries()) {
    if (!row.some(cell => String(cell ?? '').trim())) continue;
    const branchCell = normal(row[branchIndex]);
    if (branchIndex !== -1 && branchCell && ![normal(branch.id), normal(branch.label)].includes(branchCell)) {
      throw new Error(`Row ${index + 2} does not match the selected branch.`);
    }
    const [fullName, email, employeeCode, department] = columns.map(column => String(row[column] ?? '').trim());
    if (fullName.length < 2 || fullName.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255 ||
        !/^[A-Za-z0-9][A-Za-z0-9-]{0,31}$/.test(employeeCode) || !department || department.length > 120) {
      throw new Error(`Row ${index + 2} has an invalid name, email, employee ID or department.`);
    }
    records.push({ fullName, email: email.toLowerCase(), employeeCode: employeeCode.toUpperCase(), department });
  }
  if (!records.length || records.length > 50) throw new Error('Import between 1 and 50 employees per file.');
  if (new Set(records.map(row => row.email)).size !== records.length ||
      new Set(records.map(row => row.employeeCode)).size !== records.length) {
    throw new Error('Use a unique email and employee ID for every row.');
  }
  return records;
}

export async function parseRoster(file: File, branch: { id: string; label: string }) {
  if (file.size > 1_000_000) throw new Error('Choose a CSV or XLSX file under 1 MB.');
  if (/\.xlsx$/i.test(file.name)) {
    const { readSheet } = await import('read-excel-file/browser');
    return readRosterRows(await readSheet(file), branch);
  }
  if (/\.csv$/i.test(file.name)) {
    const { default: Papa } = await import('papaparse');
    const result = Papa.parse<string[]>(await file.text(), { skipEmptyLines: 'greedy' });
    if (result.errors.some(error => error.type === 'Quotes')) throw new Error('The CSV contains an invalid quoted field.');
    return readRosterRows(result.data, branch);
  }
  throw new Error('Choose a CSV or XLSX file.');
}
