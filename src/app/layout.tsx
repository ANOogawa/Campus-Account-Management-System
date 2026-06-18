import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import MobileLayout from "@/components/MobileLayout";
import { getCurrentUser, getSessionEmail, UserProfileSerializable } from "@/lib/auth";
import { hasApprovals } from "@/lib/db_utils";
import { serializeUserProfile } from "@/lib/serialization";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "学内アカウント管理システム",
  description: "Guest Account Management System",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // セッションからメールアドレスを取得
  const email = await getSessionEmail();

  // ユーザー情報を取得
  const user = email ? await getCurrentUser(email) : null;

  // 認証済みだがuser_masterに存在しない場合
  const isAuthenticatedButNotInMaster = email !== null && user === null;

  // 承認権限チェック
  const userHasApprovals = (user && user.employment_status === '正職員' && email)
    ? await hasApprovals(email)
    : false;

  const serializedUser: UserProfileSerializable | null = user ? serializeUserProfile(user) : null;

  return (
    <html lang="ja">
      <body className={`${inter.className} bg-gray-900 min-h-screen flex text-gray-100`}>
        <MobileLayout
          user={serializedUser}
          hasApprovals={userHasApprovals}
          isAuthenticatedButNotInMaster={isAuthenticatedButNotInMaster}
          authenticatedEmail={email || undefined}
        >
          {children}
        </MobileLayout>
      </body>
    </html>
  );
}
