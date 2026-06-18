import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockDeleteSession } = vi.hoisted(() => ({
  mockDeleteSession: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  deleteSession: mockDeleteSession,
}));

import { POST } from '../logout/route';

describe('POST /api/auth/logout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns success on logout', async () => {
    mockDeleteSession.mockResolvedValue(undefined);

    const res = await POST();
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(mockDeleteSession).toHaveBeenCalled();
  });

  it('returns 500 on error', async () => {
    mockDeleteSession.mockRejectedValue(new Error('Cookie error'));

    const res = await POST();
    expect(res.status).toBe(500);
    const data = await res.json();
    expect(data.error).toContain('ログアウト');
  });
});
