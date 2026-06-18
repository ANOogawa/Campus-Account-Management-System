
import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { Timestamp } from 'firebase-admin/firestore';
import { getSessionEmail, getCurrentUser } from '@/lib/auth';
import { GuestAccount } from '@/types/firestore';
import { logSystemAction } from '@/lib/logs';
import { validateGuestAccount, validateEmail } from '@/lib/validation';

export async function POST(request: Request) {
    try {
        // 1. Auth Check
        const email = await getSessionEmail();

        if (!email) {
            return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
        }

        const currentUser = await getCurrentUser(email);
        if (!currentUser || currentUser.employment_status !== "正職員") {
            return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
        }

        const body = await request.json();
        const { action, accountId, data } = body;
        // action: 'EXTEND' | 'EDIT' | 'DELEGATE' | 'APPROVE_EXTENSION' (Extension from request)

        const accountRef = db.collection('guest_accounts').doc(accountId);
        const accountSnap = await accountRef.get();

        if (!accountSnap.exists) {
            return NextResponse.json({ error: 'Account not found' }, { status: 404 });
        }

        const accountData = accountSnap.data() as GuestAccount;

        // Verify ownership (except for admin overriding, but spec says "Approver" list)
        if (accountData.approver_id !== currentUser.id && !currentUser.is_admin) {
            return NextResponse.json({ error: 'Not authorized for this account' }, { status: 403 });
        }

        let updateData: any = {
            last_updated_date: Timestamp.now()
        };

        // ログ用のデータを構築
        let logType: "extend" | "delegate" | "suspend" | "archive" | "restore" | null = null;
        let logData: Record<string, any> = {};

        switch (action) {
            case 'EXTEND':
                // Date input (data.expiration_date)
                const newDate = new Date(data.expiration_date);

                // Validation: 3 months
                const extendLimit = new Date();
                extendLimit.setMonth(extendLimit.getMonth() + 3);
                if (newDate > extendLimit) {
                    return NextResponse.json({ error: '利用期限が3ヶ月の上限を超えています' }, { status: 400 });
                }

                updateData.expiration_date = Timestamp.fromDate(newDate);
                logType = 'extend';
                logData = { expiration_date: newDate.toISOString() };
                break;

            case 'EDIT':
                // 入力値の長さチェック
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

            case 'DELEGATE':
                // メールアドレスの形式と長さチェック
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
                logType = 'delegate';
                logData = {
                    old_approver_id: accountData.approver_id,
                    new_approver_id: newApproverEmail
                };
                break;

            case 'APPROVE_EXTENSION':
                if (accountData.status !== '延長申請中' || !accountData.requested_expiration_date) {
                    return NextResponse.json({ error: 'Invalid status for approval' }, { status: 400 });
                }

                updateData.status = '利用中';
                updateData.expiration_date = accountData.requested_expiration_date;
                updateData.requested_expiration_date = null;
                logType = 'extend';
                logData = {
                    expiration_date: accountData.requested_expiration_date.toDate().toISOString(),
                    approved: true
                };
                break;

            case 'SUSPEND':
                if (accountData.status === '停止中' || accountData.status === 'アーカイブ' || accountData.status === '削除') {
                    return NextResponse.json({ error: '既に停止またはアーカイブされているアカウントです' }, { status: 400 });
                }

                updateData.status = '停止中';
                logType = 'suspend';
                logData = { previous_status: accountData.status };
                break;

            case 'ARCHIVE':
                if (accountData.status === 'アーカイブ' || accountData.status === '削除') {
                    return NextResponse.json({ error: '既にアーカイブまたは削除されているアカウントです' }, { status: 400 });
                }

                updateData.status = 'アーカイブ';
                updateData.archived_at = Timestamp.now();
                logType = 'archive';
                logData = { previous_status: accountData.status };
                break;

            case 'RESTORE':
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
                logType = 'restore';
                logData = {
                    previous_status: accountData.status,
                    new_status: updateData.status
                };
                break;

            default:
                return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
        }

        // データ更新を先に実行
        await accountRef.update(updateData);

        // ログ記録（更新成功後に実行、失敗しても更新自体は成功を返す）
        let logWarning: string | undefined;
        if (logType) {
            try {
                await logSystemAction(
                    logType,
                    currentUser.id,
                    `${currentUser.last_name} ${currentUser.first_name}`,
                    logData,
                    accountId
                );
            } catch (logError) {
                console.error(`[Update] ログ記録失敗 (${action}, ${accountId}):`, logError);
                logWarning = `処理は完了しましたが、ログ記録に失敗しました`;
            }
        }

        return NextResponse.json({ success: true, ...(logWarning ? { warning: logWarning } : {}) });

    } catch (error) {
        console.error('Update Error:', error);
        const message = error instanceof Error ? error.message : 'Internal Server Error';
        const isValidationError = error instanceof Error && !message.includes('Firestore') && !message.includes('UNAVAILABLE');
        return NextResponse.json(
            { error: message },
            { status: isValidationError ? 400 : 500 }
        );
    }
}
