const spokenDigits: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9', plus: '+',
};

export function spokenPhone(parts: string[]) {
  const tokens = parts.join(' ').toLowerCase().match(/[a-z]+|[+0-9]/g) ?? [];
  let repeat = 1;
  let number = '';
  for (const token of tokens) {
    if (token === 'double' || token === 'triple') {
      repeat = token === 'double' ? 2 : 3;
      continue;
    }
    const digit = spokenDigits[token] ?? (/^[+0-9]$/.test(token) ? token : '');
    if (digit === '+') {
      if (!number) number = '+';
    } else {
      number += digit.repeat(repeat);
    }
    repeat = 1;
  }
  return number;
}
