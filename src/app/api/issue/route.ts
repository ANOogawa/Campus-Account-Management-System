
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { Timestamp } from 'firebase-admin/firestore';
import { requireStaff, isAuthError, getOperatorName } from '@/lib/api-auth';
import { logSystemAction } from '@/lib/logs';
import { validateGuestAccount } from '@/lib/validation';
import { exceedsMonthLimit } from '@/lib/date-utils';

export async function POST(request: Request) {
    try {
        const auth = await requireStaff();
        if (isAuthError(auth)) return auth;
        const { user: currentUser } = auth;

        const body = await request.json();
        const guests = body.guests; // Array of guest objects

        // Need to use transaction to ensure serial numbers are unique
        const result = await db.runTransaction(async (transaction) => {
            const seqRef = db.collection('system_settings').doc('sequence');
            const seqDoc = await transaction.get(seqRef);

            let currentSeq = 0;
            if (seqDoc.exists) {
                currentSeq = seqDoc.data()?.guest_sequence || 0;
            }

            const newGuestsData = [];

            for (const guest of guests) {
                const validationError = validateGuestAccount({
                    last_name: guest.last_name,
                    first_name: guest.first_name,
                    department: guest.department,
                    usage_purpose: guest.usage_purpose,
                    approver_email: guest.approver_email
                });
                if (validationError) {
                    throw new Error(validationError.message);
                }

                const expDate = new Date(guest.expiration_date);
                if (exceedsMonthLimit(expDate, 3)) {
                    throw new Error(`利用期限が3ヶ月の上限を超えています: ${guest.last_name} ${guest.first_name} (${guest.expiration_date})`);
                }

                currentSeq++;
                const seqStr = String(currentSeq).padStart(4, '0');
                const newEmail = `gst-${seqStr}@ogw3.com`;

                const guestData = {
                    id: newEmail,
                    last_name: guest.last_name,
                    first_name: guest.first_name,
                    department: guest.department,
                    usage_purpose: guest.usage_purpose,
                    approver_id: guest.approver_email,
                    expiration_date: Timestamp.fromDate(expDate),
                    status: "利用中",
                    requested_expiration_date: null,
                    last_updated_date: Timestamp.now(),
                    created_at: Timestamp.now(),
                    created_by: currentUser.id
                };

                const guestRef = db.collection('guest_accounts').doc(newEmail);
                transaction.set(guestRef, guestData);
                newGuestsData.push(guestData);
            }

            transaction.set(seqRef, { guest_sequence: currentSeq }, { merge: true });

            return newGuestsData;
        });

        const operatorName = getOperatorName(currentUser);
        for (const guest of result) {
            await logSystemAction(
                'issue',
                currentUser.id,
                operatorName,
                {
                    target_account_id: guest.id,
                    last_name: guest.last_name,
                    first_name: guest.first_name,
                    department: guest.department,
                    approver_id: guest.approver_id,
                    usage_purpose: guest.usage_purpose,
                    expiration_date: guest.expiration_date.toDate().toISOString()
                },
                guest.id
            );
        }

        return NextResponse.json({ success: true, count: result.length });
    } catch (error) {
        console.error('Issue Error:', error);
        return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal Server Error' }, { status: 500 });
    }
}

// Pseudo function for Admin SDK
async function createGoogleAccount(guest: any) {
    // const admin = google.admin('directory_v1');
    // await admin.users.insert({
    //     requestBody: {
    //         primaryEmail: guest.id,
    //         name: { familyName: guest.last_name, givenName: guest.first_name },
    //         password: 'TemporaryPassword123!',
    //         orgUnitPath: '/Guests'
    //     }
    // });
}
