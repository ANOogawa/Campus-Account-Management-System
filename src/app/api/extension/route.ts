
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { Timestamp } from 'firebase-admin/firestore';
import { requireAuth, isAuthError, getOperatorName } from '@/lib/api-auth';
import { logSystemAction } from '@/lib/logs';
import { exceedsMonthLimit } from '@/lib/date-utils';

export async function POST(request: Request) {
    try {
        const auth = await requireAuth();
        if (isAuthError(auth)) return auth;
        const { email, user: currentUser } = auth;

        // Check if account exists in guest_accounts
        const accountRef = db.collection('guest_accounts').doc(email);
        const accountSnap = await accountRef.get();

        if (!accountSnap.exists) {
            return NextResponse.json({ error: 'Guest account not found' }, { status: 404 });
        }

        const body = await request.json();
        const { requested_date } = body;

        if (!requested_date) {
            return NextResponse.json({ error: 'Date required' }, { status: 400 });
        }

        const reqDate = new Date(requested_date);

        if (exceedsMonthLimit(reqDate, 3)) {
            return NextResponse.json({ error: '延長希望日が3ヶ月の上限を超えています' }, { status: 400 });
        }

        // Update Firestore
        await accountRef.update({
            status: '延長申請中',
            requested_expiration_date: Timestamp.fromDate(reqDate),
            last_updated_date: Timestamp.now()
        });

        // Firestoreにログ保存
        if (currentUser) {
            await logSystemAction(
                'extension_request',
                email,
                getOperatorName(currentUser),
                {
                    requested_date: reqDate.toISOString()
                },
                email
            );
        }

        return NextResponse.json({ success: true });

    } catch (error) {
        console.error('Extension Request Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
