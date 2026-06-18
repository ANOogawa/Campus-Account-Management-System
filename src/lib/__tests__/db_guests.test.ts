import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockGet, mockWhere, mockBatch } = vi.hoisted(() => {
  const mockGet = vi.fn();
  const mockWhere = vi.fn();
  const mockBatch = vi.fn();
  return { mockGet, mockWhere, mockBatch };
});

vi.mock('../firebase', () => ({
  db: {
    collection: vi.fn(() => ({
      where: mockWhere,
      get: mockGet,
    })),
    batch: mockBatch,
  },
}));

vi.mock('firebase-admin/firestore', () => ({
  Timestamp: {
    now: vi.fn(() => ({ seconds: Date.now() / 1000, nanoseconds: 0 })),
    fromDate: vi.fn((date: Date) => ({
      seconds: date.getTime() / 1000,
      nanoseconds: 0,
      toDate: () => date,
    })),
  },
}));

import { getManagedAccounts, getAllAccounts } from '../db_guests';

function makeTimestamp(date: Date) {
  return {
    seconds: date.getTime() / 1000,
    nanoseconds: 0,
    toDate: () => date,
  };
}

function makeAccount(overrides: Record<string, unknown> = {}) {
  return {
    id: 'gst-0001@ogw3.com',
    last_name: '田中',
    first_name: '太郎',
    department: '情報部',
    usage_purpose: 'テスト',
    approver_id: 'approver@example.com',
    expiration_date: makeTimestamp(new Date('2025-06-01')),
    status: '利用中',
    requested_expiration_date: null,
    last_updated_date: makeTimestamp(new Date('2025-01-15')),
    ...overrides,
  };
}

describe('getManagedAccounts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWhere.mockReturnValue({ get: mockGet });
    mockBatch.mockReturnValue({
      update: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('returns empty array when no accounts exist', async () => {
    mockGet.mockResolvedValue({ empty: true });

    const result = await getManagedAccounts('approver@example.com');
    expect(result).toEqual([]);
  });

  it('excludes accounts with status 削除', async () => {
    const accounts = [
      makeAccount({ id: 'gst-0001@ogw3.com', status: '利用中' }),
      makeAccount({ id: 'gst-0002@ogw3.com', status: '削除' }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getManagedAccounts('approver@example.com');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('gst-0001@ogw3.com');
  });

  it('excludes stopped accounts older than 6 months', async () => {
    const eightMonthsAgo = new Date();
    eightMonthsAgo.setMonth(eightMonthsAgo.getMonth() - 8);

    const accounts = [
      makeAccount({ id: 'gst-0001@ogw3.com', status: '利用中' }),
      makeAccount({
        id: 'gst-0002@ogw3.com',
        status: '停止中',
        last_updated_date: makeTimestamp(eightMonthsAgo),
      }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getManagedAccounts('approver@example.com');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('gst-0001@ogw3.com');
  });

  it('keeps recently stopped accounts', async () => {
    const oneMonthAgo = new Date();
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);

    const accounts = [
      makeAccount({
        id: 'gst-0001@ogw3.com',
        status: '停止中',
        last_updated_date: makeTimestamp(oneMonthAgo),
      }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getManagedAccounts('approver@example.com');
    expect(result).toHaveLength(1);
  });

  it('excludes archived accounts older than 6 months', async () => {
    const eightMonthsAgo = new Date();
    eightMonthsAgo.setMonth(eightMonthsAgo.getMonth() - 8);

    const accounts = [
      makeAccount({
        id: 'gst-0001@ogw3.com',
        status: 'アーカイブ',
        archived_at: makeTimestamp(eightMonthsAgo),
      }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getManagedAccounts('approver@example.com');
    expect(result).toHaveLength(0);
  });

  it('keeps recently archived accounts', async () => {
    const oneMonthAgo = new Date();
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);

    const accounts = [
      makeAccount({
        id: 'gst-0001@ogw3.com',
        status: 'アーカイブ',
        archived_at: makeTimestamp(oneMonthAgo),
      }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getManagedAccounts('approver@example.com');
    expect(result).toHaveLength(1);
  });

  it('sorts by last_updated_date descending', async () => {
    const accounts = [
      makeAccount({ id: 'gst-0001@ogw3.com', last_updated_date: makeTimestamp(new Date('2025-01-01')) }),
      makeAccount({ id: 'gst-0002@ogw3.com', last_updated_date: makeTimestamp(new Date('2025-03-01')) }),
      makeAccount({ id: 'gst-0003@ogw3.com', last_updated_date: makeTimestamp(new Date('2025-02-01')) }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getManagedAccounts('approver@example.com');
    expect(result[0].id).toBe('gst-0002@ogw3.com');
    expect(result[1].id).toBe('gst-0003@ogw3.com');
    expect(result[2].id).toBe('gst-0001@ogw3.com');
  });
});

describe('getAllAccounts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockWhere.mockReturnValue({ get: mockGet });
    mockBatch.mockReturnValue({
      update: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    });
  });

  it('returns empty array when no accounts exist', async () => {
    mockGet.mockResolvedValue({ empty: true });

    const result = await getAllAccounts();
    expect(result).toEqual([]);
  });

  it('excludes accounts with status 削除', async () => {
    const accounts = [
      makeAccount({ id: 'gst-0001@ogw3.com', status: '利用中' }),
      makeAccount({ id: 'gst-0002@ogw3.com', status: '削除' }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getAllAccounts();
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('gst-0001@ogw3.com');
  });

  it('excludes old archived accounts', async () => {
    const eightMonthsAgo = new Date();
    eightMonthsAgo.setMonth(eightMonthsAgo.getMonth() - 8);

    const accounts = [
      makeAccount({ id: 'gst-0001@ogw3.com', status: '利用中' }),
      makeAccount({
        id: 'gst-0002@ogw3.com',
        status: 'アーカイブ',
        archived_at: makeTimestamp(eightMonthsAgo),
      }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getAllAccounts();
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('gst-0001@ogw3.com');
  });

  it('sorts by last_updated_date descending', async () => {
    const accounts = [
      makeAccount({ id: 'gst-0001@ogw3.com', last_updated_date: makeTimestamp(new Date('2025-01-01')) }),
      makeAccount({ id: 'gst-0002@ogw3.com', last_updated_date: makeTimestamp(new Date('2025-03-01')) }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getAllAccounts();
    expect(result[0].id).toBe('gst-0002@ogw3.com');
    expect(result[1].id).toBe('gst-0001@ogw3.com');
  });

  it('does NOT exclude stopped accounts (unlike getManagedAccounts)', async () => {
    const eightMonthsAgo = new Date();
    eightMonthsAgo.setMonth(eightMonthsAgo.getMonth() - 8);

    const accounts = [
      makeAccount({
        id: 'gst-0001@ogw3.com',
        status: '停止中',
        last_updated_date: makeTimestamp(eightMonthsAgo),
      }),
    ];

    mockGet.mockResolvedValue({
      empty: false,
      forEach: (cb: (doc: { data: () => unknown }) => void) => {
        accounts.forEach(a => cb({ data: () => a }));
      },
    });

    const result = await getAllAccounts();
    expect(result).toHaveLength(1);
  });
});
