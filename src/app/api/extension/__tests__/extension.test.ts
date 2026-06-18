import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockGetSessionEmail,
  mockGetCurrentUser,
  mockLogSystemAction,
  mockDocUpdate,
  mockCollectionDoc,
} = vi.hoisted(() => ({
  mockGetSessionEmail: vi.fn(),
  mockGetCurrentUser: vi.fn(),
  mockLogSystemAction: vi.fn(),
  mockDocUpdate: vi.fn(),
  mockCollectionDoc: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getSessionEmail: mockGetSessionEmail,
  getCurrentUser: mockGetCurrentUser,
}));

vi.mock('@/lib/firebase', () => ({
  db: {
    collection: vi.fn(() => ({
      doc: mockCollectionDoc,
    })),
  },
}));

vi.mock('@/lib/logs', () => ({
  logSystemAction: mockLogSystemAction,
}));

vi.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: vi.fn(() => ({ seconds: 1000, nanoseconds: 0 })),
    fromDate: vi.fn((date: Date) => ({ seconds: date.getTime() / 1000, nanoseconds: 0 })),
  },
}));

import { POST } from '../route';

function makeRequest(body: Record<string, unknown>): Request {
  return new Request('http://localhost/api/extension', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/extension', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogSystemAction.mockResolvedValue(undefined);
  });

  it('returns 401 when no session', async () => {
    mockGetSessionEmail.mockResolvedValue(null);
    const res = await POST(makeRequest({ requested_date: '2025-06-01' }));
    expect(res.status).toBe(401);
  });

  it('returns 404 when guest account not found', async () => {
    mockGetSessionEmail.mockResolvedValue('guest@ogw3.com');
    mockGetCurrentUser.mockResolvedValue(null);
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: false }),
      update: mockDocUpdate,
    });

    const res = await POST(makeRequest({ requested_date: '2025-06-01' }));
    expect(res.status).toBe(404);
  });

  it('returns 400 when no date is provided', async () => {
    mockGetSessionEmail.mockResolvedValue('guest@ogw3.com');
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: true }),
      update: mockDocUpdate,
    });

    const res = await POST(makeRequest({}));
    expect(res.status).toBe(400);
  });

  it('returns 400 when date exceeds 3 months', async () => {
    mockGetSessionEmail.mockResolvedValue('guest@ogw3.com');
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: true }),
      update: mockDocUpdate,
    });

    const tooFar = new Date();
    tooFar.setMonth(tooFar.getMonth() + 4);

    const res = await POST(makeRequest({ requested_date: tooFar.toISOString() }));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('3ヶ月');
  });

  it('creates extension request successfully', async () => {
    mockGetSessionEmail.mockResolvedValue('guest@ogw3.com');
    mockGetCurrentUser.mockResolvedValue({
      id: 'guest@ogw3.com',
      last_name: '山田',
      first_name: '花子',
      employment_status: 'ゲスト',
    });
    mockDocUpdate.mockResolvedValue(undefined);
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: true }),
      update: mockDocUpdate,
    });

    const futureDate = new Date();
    futureDate.setMonth(futureDate.getMonth() + 1);

    const res = await POST(makeRequest({ requested_date: futureDate.toISOString() }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);

    const updateArg = mockDocUpdate.mock.calls[0][0];
    expect(updateArg.status).toBe('延長申請中');
  });
});
