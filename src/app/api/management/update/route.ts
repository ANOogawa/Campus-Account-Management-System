
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { Timestamp } from 'firebase-admin/firestore';
import { requireStaff, isAuthError, getOperatorName } from '@/lib/api-auth';
import { GuestAccount } from '@/types/firestore';
import { logSystemAction } from '@/lib/logs';
import { validateGuestAccount, validateEmail } from '@/lib/validation';
import { exceedsMonthLimit } from '@/lib/date-utils';

export async function POST(request: Request) {
    try {
        const auth = await requireStaff();
        if (isAuthError(auth)) return auth;
        const { user: currentUser } = auth;
        const operatorName = getOperatorName(currentUser);

        const body = await request.json();
        const { action, accountId, data } = body;

        const accountRef = db.collection('guest_accounts').doc(accountId);
        const accountSnap = await accountRef.get();

        if (!accountSnap.exists) {
            return NextResponse.json({ error: 'Account not found' }, { status: 404 });
        }

        const accountData = accountSnap.data() as GuestAccount;

        // Verify ownership (except for admin overriding)
        if (accountData.approver_id !== currentUser.id && !currentUser.is_admin) {
            return NextResponse.json({ error: 'Not authorized for this account' }, { status: 403 });
        }

        const updateData: Record<string, unknown> = {
            last_updated_date: Timestamp.now()
        };

        switch (action) {
            case 'EXTEND': {
                const newDate = new Date(data.expiration_date);
                if (exceedsMonthLimit(newDate, 3)) {
                    return NextResponse.json({ error: '利用期限が3ヶ月の上限を超えています' }, { status: 400 });
                }

                updateData.expiration_date = Timestamp.fromDate(newDate);
                
                await logSystemAction(
                    'extend',
                    currentUser.id,
                    operatorName,
                    { expiration_date: newDate.toISOString() },
                    accountId
                );
                break;
            }

            case 'EDIT': {
                const editValidationError = validateGuestAccount({
                    last_name: data.last_name,
                    first_name: data.first_name,
                    department: data.department,
                    usage_purpose: data.usage_purpose
                });
                if (editValidationError) {
                    return NextResponse.json({ error: editValidationError.message }, { status: 400 });
                }

                updateData.last_name = data.last_name;
                updateData.first_name = data.first_name;
                updateData.department = data.department;
                updateData.usage_purpose = data.usage_purpose;
                break;
            }

            case 'DELEGATE': {
                const newApproverEmail = data.new_approver_id;
                const emailValidationError = validateEmail(newApproverEmail, '委譲先承認者メールアドレス');
                if (emailValidationError) {
                    return NextResponse.json({ error: emailValidationError.message }, { status: 400 });
                }

                // Check if new approver exists and is staff
                const newApproverRef = await db.collection('user_master').doc(newApproverEmail).get();
                if (!newApproverRef.exists) {
                    return NextResponse.json({ error: '指定されたメールアドレスのユーザーが見つかりませんでした' }, { status: 400 });
                }
                const newApproverData = newApproverRef.data();
                if (newApproverData?.employment_status !== '正職員') {
                    return NextResponse.json({ error: '指定されたユーザーは正職員ではありません。正職員のみ承認者として指定できます。' }, { status: 400 });
                }

                updateData.approver_id = newApproverEmail;

                await logSystemAction(
                    'delegate',
                    currentUser.id,
                    operatorName,
                    {
                        old_approver_id: accountData.approver_id,
                        new_approver_id: newApproverEmail
                    },
                    accountId
                );

                console.log(`Email sent to ${currentUser.id} and ${newApproverEmail}`);
                break;
            }

            case 'APPROVE_EXTENSION': {
                if (accountData.status !== '延長申請中' || !accountData.requested_expiration_date) {
                    return NextResponse.json({ error: 'Invalid status for approval' }, { status: 400 });
                }

                updateData.status = '利用中';
                updateData.expiration_date = accountData.requested_expiration_date;
                updateData.requested_expiration_date = null;
                
                await logSystemAction(
                    'extend',
                    currentUser.id,
                    operatorName,
                    {
                        expiration_date: accountData.requested_expiration_date.toDate().toISOString(),
                        approved: true
                    },
                    accountId
                );
                break;
            }

            case 'SUSPEND': {
                if (accountData.status === '停止中' || accountData.status === 'アーカイブ' || accountData.status === '削除') {
                    return NextResponse.json({ error: '既に停止またはアーカイブされているアカウントです' }, { status: 400 });
                }

                updateData.status = '停止中';
                
                await logSystemAction(
                    'suspend',
                    currentUser.id,
                    operatorName,
                    { previous_status: accountData.status },
                    accountId
                );
                break;
            }

            case 'ARCHIVE': {
                if (accountData.status === 'アーカイブ' || accountData.status === '削除') {
                    return NextResponse.json({ error: '既にアーカイブまたは削除されているアカウントです' }, { status: 400 });
                }

                updateData.status = 'アーカイブ';
                updateData.archived_at = Timestamp.now();
                
                await logSystemAction(
                    'archive',
                    currentUser.id,
                    operatorName,
                    { previous_status: accountData.status },
                    accountId
                );
                break;
            }

            case 'RESTORE': {
                if (accountData.status !== '停止中' && accountData.status !== 'アーカイブ') {
                    return NextResponse.json({ error: '停止中またはアーカイブのアカウントのみ復旧できます' }, { status: 400 });
                }

                const expirationDate = accountData.expiration_date.toDate();
                const now = new Date();
                
                if (expirationDate < now) {
                    updateData.status = '申請中';
                } else {
                    updateData.status = '利用中';
                }
                
                updateData.archived_at = null;
                
                await logSystemAction(
                    'restore',
                    currentUser.id,
                    operatorName,
                    {
                        previous_status: accountData.status,
                        new_status: updateData.status
                    },
                    accountId
                );
                break;
            }

            default:
                return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
        }

        await accountRef.update(updateData);

        return NextResponse.json({ success: true });

    } catch (error) {
        console.error('Management Update Error:', error);
        return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
}
