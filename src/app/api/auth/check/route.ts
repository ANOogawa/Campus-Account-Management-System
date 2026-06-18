import { NextResponse } from 'next/server';
import { requireAuth, isAuthError } from '@/lib/api-auth';
import { serializeUserProfile } from '@/lib/serialization';

export async function GET() {
    try {
        const auth = await requireAuth();
        if (isAuthError(auth)) return auth;

        const { user } = auth;
        
        if (!user) {
            return NextResponse.json({ authenticated: false }, { status: 401 });
        }

        return NextResponse.json({ 
            authenticated: true,
            user: serializeUserProfile(user)
        });
    } catch (error) {
        console.error('Auth check error:', error);
        return NextResponse.json({ authenticated: false }, { status: 401 });
    }
}
