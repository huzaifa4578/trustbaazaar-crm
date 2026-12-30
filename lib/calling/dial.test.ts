import { describe, expect, it } from 'vitest';
import { manualDialUri } from './dial';
describe('manualDialUri', () => {
  it('normalizes international numbers', () => expect(manualDialUri('+91 98765 43210')).toBe('tel:+919876543210'));
  it('rejects service codes and injected parameters', () => { for (const value of ['*123#', '1234567;ext=1', 'javascript:alert(1)', '123', '']) expect(manualDialUri(value)).toBeNull(); });
});
