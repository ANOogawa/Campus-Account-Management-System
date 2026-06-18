
import { db } from './firebase';
import { GuestAccount } from '@/types/firestore';
import { Timestamp } from 'firebase-admin/firestore';

/**
 * 6ヶ月経過したアーカイブを自動的に「削除」ステータスに更新する
 * この関数は表示時に呼び出されるが、非同期で実行されるため、パフォーマンスへの影響は最小限
 */
async function updateExpiredArchives(): Promise<void> {
    try {
        const sixMonthsAgo = new Date();
        sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
        const sixMonthsAgoTimestamp = Timestamp.fromDate(sixMonthsAgo);

        const snapshot = await db.collection('guest_accounts')
            .where('status', '==', 'アーカイブ')
            .get();

        const batch = db.batch();
        let batchCount = 0;

        snapshot.forEach(doc => {
            const data = doc.data() as GuestAccount;
            if (data.archived_at && data.archived_at < sixMonthsAgoTimestamp) {
                batch.update(doc.ref, {
                    status: '削除',
                    last_updated_date: Timestamp.now()
                });
                batchCount++;
            }
        });

        if (batchCount > 0) {
            await batch.commit();
        }
    } catch (error) {
        console.error('Failed to update expired archives:', error);
        // エラーが発生しても処理を続行
    }
}

/**
 * Filter and sort accounts, applying common exclusion rules:
 *  - Exclude "削除" status
 *  - Exclude "アーカイブ" older than 6 months
 *  - Optionally exclude "停止中" older than 6 months (managed view only)
 */
function filterAndSortAccounts(
    snapshot: FirebaseFirestore.QuerySnapshot,
    options: { excludeOldStopped?: boolean } = {}
): GuestAccount[] {
    const { excludeOldStopped = false } = options;
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

    const accounts: GuestAccount[] = [];

    snapshot.forEach(doc => {
        const data = doc.data() as GuestAccount;

        if (data.status === '削除') {
            return;
        }

        if (excludeOldStopped && data.status === '停止中') {
            const lastUpdated = data.last_updated_date?.toDate() || new Date(0);
            if (lastUpdated < sixMonthsAgo) {
                return;
            }
        }

        if (data.status === 'アーカイブ') {
            const archivedAt = data.archived_at?.toDate();
            if (archivedAt && archivedAt < sixMonthsAgo) {
                return;
            }
        }

        accounts.push(data);
    });

    return accounts.sort((a, b) => {
        const dateA = a.last_updated_date?.toDate().getTime() || 0;
        const dateB = b.last_updated_date?.toDate().getTime() || 0;
        return dateB - dateA;
    });
}

export async function getManagedAccounts(approverEmail: string): Promise<GuestAccount[]> {
    // 6ヶ月経過したアーカイブを自動的に「削除」ステータスに更新（非同期で実行）
    updateExpiredArchives().catch(console.error);

    const snapshot = await db.collection('guest_accounts')
        .where('approver_id', '==', approverEmail)
        .get();

    if (snapshot.empty) {
        return [];
    }

    return filterAndSortAccounts(snapshot, { excludeOldStopped: true });
}

export async function getAllAccounts(): Promise<GuestAccount[]> {
    // 6ヶ月経過したアーカイブを自動的に「削除」ステータスに更新（非同期で実行）
    updateExpiredArchives().catch(console.error);

    const snapshot = await db.collection('guest_accounts').get();

    if (snapshot.empty) {
        return [];
    }

    return filterAndSortAccounts(snapshot);
}
