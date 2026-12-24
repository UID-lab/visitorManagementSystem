import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RecoveryCompletion } from './password-reset.controller';

const token = 'a'.repeat(43);

async function passwordErrors(password: string) {
  const input = plainToInstance(RecoveryCompletion, { token, password });
  const errors = await validate(input);
  return errors.filter(error => error.property === 'password');
}

describe('create-new-password minimum length', () => {
  it('rejects a 4-character password', async () => {
    expect(await passwordErrors('Ab1!')).not.toHaveLength(0);
  });

  it('accepts a 5-character password meeting complexity rules', async () => {
    expect(await passwordErrors('Abc1!')).toHaveLength(0);
  });

  it('still rejects a 5-character password without uppercase or a number/symbol', async () => {
    expect(await passwordErrors('abcde')).not.toHaveLength(0);
  });
});
