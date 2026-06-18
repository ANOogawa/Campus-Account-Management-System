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
    now: vi.fn(() => ({ seconds: 1000, nanoseconds: 0, toDate: () => new Date('2025-01-01') })),
    fromDate: vi.fn((date: Date) => ({
      seconds: date.getTime() / 1000,
      nanoseconds: 0,
      toDate: () => date,
    })),
  },
}));

import { POST } from '../update/route';

function makeRequest(body: Record<string, unknown>): Request {
  return new Request('http://localhost/api/management/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const staffUser = {
  id: 'staff@example.com',
  last_name: '田中',
  first_name: '太郎',
  department: '情報部',
  employment_status: '正職員',
  is_admin: false,
};

const adminUser = {
  ...staffUser,
  id: 'admin@example.com',
  is_admin: true,
};

describe('POST /api/management/update', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLogSystemAction.mockResolvedValue(undefined);
  });

  it('returns 401 when no session', async () => {
    mockGetSessionEmail.mockResolvedValue(null);
    const res = await POST(makeRequest({ action: 'EXTEND', accountId: 'gst@ogw3.com', data: {} }));
    expect(res.status).toBe(401);
  });

  it('returns 403 when user is not staff', async () => {
    mockGetSessionEmail.mockResolvedValue('guest@example.com');
    mockGetCurrentUser.mockResolvedValue({
      ...staffUser,
      id: 'guest@example.com',
      employment_status: 'ゲスト',
    });

    const res = await POST(makeRequest({ action: 'EXTEND', accountId: 'gst@ogw3.com', data: {} }));
    expect(res.status).toBe(403);
  });

  it('returns 404 when account does not exist', async () => {
    mockGetSessionEmail.mockResolvedValue('staff@example.com');
    mockGetCurrentUser.mockResolvedValue(staffUser);
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({ exists: false }),
      update: mockDocUpdate,
    });

    const res = await POST(makeRequest({ action: 'EXTEND', accountId: 'gst@ogw3.com', data: {} }));
    expect(res.status).toBe(404);
  });

  it('returns 403 when user is not the approver and not admin', async () => {
    mockGetSessionEmail.mockResolvedValue('staff@example.com');
    mockGetCurrentUser.mockResolvedValue(staffUser);
    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({
        exists: true,
        data: () => ({ approver_id: 'other@example.com', status: '利用中' }),
      }),
      update: mockDocUpdate,
    });

    const res = await POST(makeRequest({ action: 'EXTEND', accountId: 'gst@ogw3.com', data: {} }));
    expect(res.status).toBe(403);
  });

  describe('EXTEND action', () => {
    it('extends expiration within 3 months', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);
      mockDocUpdate.mockResolvedValue(undefined);

      const futureDate = new Date();
      futureDate.setMonth(futureDate.getMonth() + 2);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({ approver_id: 'staff@example.com', status: '利用中' }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'EXTEND',
        accountId: 'gst@ogw3.com',
        data: { expiration_date: futureDate.toISOString() },
      }));

      expect(res.status).toBe(200);
      expect(mockDocUpdate).toHaveBeenCalled();
      expect(mockLogSystemAction).toHaveBeenCalledWith('extend', expect.any(String), expect.any(String), expect.any(Object), 'gst@ogw3.com');
    });

    it('rejects extension beyond 3 months', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);

      const tooFar = new Date();
      tooFar.setMonth(tooFar.getMonth() + 4);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({ approver_id: 'staff@example.com', status: '利用中' }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'EXTEND',
        accountId: 'gst@ogw3.com',
        data: { expiration_date: tooFar.toISOString() },
      }));

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain('3ヶ月');
    });
  });

  describe('EDIT action', () => {
    it('updates account info', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);
      mockDocUpdate.mockResolvedValue(undefined);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({ approver_id: 'staff@example.com', status: '利用中' }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'EDIT',
        accountId: 'gst@ogw3.com',
        data: {
          last_name: '山田',
          first_name: '花子',
          department: '総務部',
          usage_purpose: '業務用',
        },
      }));

      expect(res.status).toBe(200);
      const updateArg = mockDocUpdate.mock.calls[0][0];
      expect(updateArg.last_name).toBe('山田');
    });

    it('rejects edit with too-long fields', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({ approver_id: 'staff@example.com', status: '利用中' }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'EDIT',
        accountId: 'gst@ogw3.com',
        data: {
          last_name: 'あ'.repeat(25),
          first_name: '花子',
          department: '総務部',
          usage_purpose: '業務用',
        },
      }));

      expect(res.status).toBe(400);
    });
  });

  describe('SUSPEND action', () => {
    it('suspends an active account', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);
      mockDocUpdate.mockResolvedValue(undefined);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({ approver_id: 'staff@example.com', status: '利用中' }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'SUSPEND',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(200);
      const updateArg = mockDocUpdate.mock.calls[0][0];
      expect(updateArg.status).toBe('停止中');
    });

    it('rejects suspending already-stopped account', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({ approver_id: 'staff@example.com', status: '停止中' }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'SUSPEND',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(400);
    });
  });

  describe('ARCHIVE action', () => {
    it('archives an active account', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);
      mockDocUpdate.mockResolvedValue(undefined);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({ approver_id: 'staff@example.com', status: '利用中' }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'ARCHIVE',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(200);
      const updateArg = mockDocUpdate.mock.calls[0][0];
      expect(updateArg.status).toBe('アーカイブ');
    });

    it('rejects archiving already-archived account', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({ approver_id: 'staff@example.com', status: 'アーカイブ' }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'ARCHIVE',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(400);
    });
  });

  describe('RESTORE action', () => {
    it('restores a stopped account with valid expiration to 利用中', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);
      mockDocUpdate.mockResolvedValue(undefined);

      const futureDate = new Date();
      futureDate.setMonth(futureDate.getMonth() + 1);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({
            approver_id: 'staff@example.com',
            status: '停止中',
            expiration_date: { toDate: () => futureDate },
          }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'RESTORE',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(200);
      const updateArg = mockDocUpdate.mock.calls[0][0];
      expect(updateArg.status).toBe('利用中');
      expect(updateArg.archived_at).toBeNull();
    });

    it('restores an expired account to 申請中', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);
      mockDocUpdate.mockResolvedValue(undefined);

      const pastDate = new Date();
      pastDate.setMonth(pastDate.getMonth() - 1);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({
            approver_id: 'staff@example.com',
            status: 'アーカイブ',
            expiration_date: { toDate: () => pastDate },
          }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'RESTORE',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(200);
      const updateArg = mockDocUpdate.mock.calls[0][0];
      expect(updateArg.status).toBe('申請中');
    });

    it('rejects restoring an active account', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({
            approver_id: 'staff@example.com',
            status: '利用中',
            expiration_date: { toDate: () => new Date() },
          }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'RESTORE',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(400);
    });
  });

  describe('APPROVE_EXTENSION action', () => {
    it('approves an extension request', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);
      mockDocUpdate.mockResolvedValue(undefined);

      const futureDate = new Date();
      futureDate.setMonth(futureDate.getMonth() + 2);
      const mockTimestamp = { toDate: () => futureDate };

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({
            approver_id: 'staff@example.com',
            status: '延長申請中',
            requested_expiration_date: mockTimestamp,
          }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'APPROVE_EXTENSION',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(200);
      const updateArg = mockDocUpdate.mock.calls[0][0];
      expect(updateArg.status).toBe('利用中');
      expect(updateArg.requested_expiration_date).toBeNull();
    });

    it('rejects approval when account is not in extension request state', async () => {
      mockGetSessionEmail.mockResolvedValue('staff@example.com');
      mockGetCurrentUser.mockResolvedValue(staffUser);

      mockCollectionDoc.mockReturnValue({
        get: vi.fn().mockResolvedValue({
          exists: true,
          data: () => ({
            approver_id: 'staff@example.com',
            status: '利用中',
            requested_expiration_date: null,
          }),
        }),
        update: mockDocUpdate,
      });

      const res = await POST(makeRequest({
        action: 'APPROVE_EXTENSION',
        accountId: 'gst@ogw3.com',
        data: {},
      }));

      expect(res.status).toBe(400);
    });
  });

  it('returns 400 for invalid action', async () => {
    mockGetSessionEmail.mockResolvedValue('staff@example.com');
    mockGetCurrentUser.mockResolvedValue(staffUser);

    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({
        exists: true,
        data: () => ({ approver_id: 'staff@example.com', status: '利用中' }),
      }),
      update: mockDocUpdate,
    });

    const res = await POST(makeRequest({
      action: 'INVALID_ACTION',
      accountId: 'gst@ogw3.com',
      data: {},
    }));

    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain('Invalid action');
  });

  it('admin can update accounts they do not own', async () => {
    mockGetSessionEmail.mockResolvedValue('admin@example.com');
    mockGetCurrentUser.mockResolvedValue(adminUser);
    mockDocUpdate.mockResolvedValue(undefined);

    mockCollectionDoc.mockReturnValue({
      get: vi.fn().mockResolvedValue({
        exists: true,
        data: () => ({ approver_id: 'other@example.com', status: '利用中' }),
      }),
      update: mockDocUpdate,
    });

    const res = await POST(makeRequest({
      action: 'SUSPEND',
      accountId: 'gst@ogw3.com',
      data: {},
    }));

    expect(res.status).toBe(200);
  });
});
