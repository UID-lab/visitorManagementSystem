import { describe, expect, it } from 'vitest';
import { parseRoster, readRosterRows } from './employeeRoster';
import { toVisitorPhone } from '../ui/VisitorPhoneFields';

const branch = { id: 'branch-blr', label: 'Bengaluru' };

describe('employee roster', () => {
  it('maps columns by header and ignores a role supplied in CSV', async () => {
    const file = new File(['Department,Employee ID,Email ID,Role,Name\r\n"Quality, Operations",EMP-0042,HOST@example.com,SUPER_ADMIN,New Employee'], 'roster.csv');
    await expect(parseRoster(file, branch)).resolves.toEqual([
      { department: 'Quality, Operations', employeeCode: 'EMP-0042', email: 'host@example.com', fullName: 'New Employee' },
    ]);
  });

  it('rejects a mismatched branch and duplicate IDs', () => {
    const headers = ['Full name', 'Email', 'Employee ID', 'Department', 'Branch'];
    const row = ['New Employee', 'host@example.com', 'EMP-0042', 'Quality', 'Bengaluru'];
    expect(() => readRosterRows([headers, [...row.slice(0, 4), 'Nashik']], branch)).toThrow('selected branch');
    expect(() => readRosterRows([headers, row, row], branch)).toThrow('unique');
  });

  it('accepts any visible characters in an employee ID but not empty or over-long ones', () => {
    const headers = ['Full name', 'Email', 'Employee ID', 'Department'];
    const read = (code: string) => readRosterRows([headers, ['New Employee', 'host@example.com', code, 'Quality']], branch);
    expect(read("a/b<c>}{'\"\\ #é")[0].employeeCode).toBe("A/B<C>}{'\"\\ #É");
    expect(() => read('')).toThrow('employee ID');
    expect(() => read('x'.repeat(33))).toThrow('employee ID');
  });
});

it('uses the selected calling code and rejects a mismatched international number', () => {
  expect(toVisitorPhone('98765 43210', 'IN')).toBe('+919876543210');
  expect(toVisitorPhone('020 7946 0958', 'GB')).toBe('+442079460958');
  expect(toVisitorPhone('+44 20 7946 0958', 'IN')).toBeUndefined();
});
