import { getServerSession } from "next-auth";
import { authOptions } from "@/server/auth/options";
import { getPrismaClient } from "@/server/db/client";
import { findActiveAdminUserById } from "@/server/repositories/admin-users";

export interface ActiveAdminSession {
  admin: {
    id: string;
    email: string;
    role: "ADMIN";
    isActive: true;
  };
}

export async function getActiveAdminSession(): Promise<ActiveAdminSession | null> {
  const session = await getServerSession(authOptions);
  const adminId = session?.user?.id;

  if (!adminId || session.user.role !== "ADMIN") {
    return null;
  }

  const admin = await findActiveAdminUserById(adminId, getPrismaClient());

  if (!admin) {
    return null;
  }

  return {
    admin: {
      id: admin.id,
      email: admin.email,
      role: "ADMIN",
      isActive: true,
    },
  };
}
