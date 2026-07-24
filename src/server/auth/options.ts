import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { adminLoginSchema } from "@/lib/validation/admin-auth";
import { findAdminUserByEmail } from "@/server/repositories/admin-users";
import { verifyPassword } from "@/server/auth/password";

const authSecret = process.env.AUTH_SECRET;

export const authOptions = {
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 8,
  },
  pages: {
    signIn: "/admin/login",
  },
  providers: [
    CredentialsProvider({
      name: "Admin login",
      credentials: {
        email: {
          label: "E-mail",
          type: "email",
        },
        password: {
          label: "Heslo",
          type: "password",
        },
      },
      async authorize(rawCredentials) {
        const parsed = adminLoginSchema.safeParse(rawCredentials);

        if (!parsed.success) {
          return null;
        }

        const admin = await findAdminUserByEmail(parsed.data.email);

        if (!admin || !admin.isActive) {
          return null;
        }

        const valid = await verifyPassword(admin.passwordHash, parsed.data.password);

        if (!valid) {
          return null;
        }

        return {
          id: admin.id,
          email: admin.email,
          role: admin.role,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user?.role !== undefined) {
        token.role = user.role;
      }

      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub ?? "";
        if (token.role !== undefined) {
          session.user.role = token.role;
        }
      }

      return session;
    },
  },
  ...(authSecret ? { secret: authSecret } : {}),
} satisfies NextAuthOptions;
