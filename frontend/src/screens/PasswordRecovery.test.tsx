import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', { location: { hash: '#reset-token', pathname: '/reset' } });

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { PasswordRecovery } from './PasswordRecovery';

describe('create-new-password form', () => {
  it('uses a 5-character minimum on both password fields', () => {
    const html = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><MemoryRouter><PasswordRecovery completing /></MemoryRouter></QueryClientProvider>);

    expect(html.match(/minLength="5"/g)).toHaveLength(2);
    expect(html).toContain('Use at least 5 characters, including an uppercase letter and a number or symbol.');
  });
});
