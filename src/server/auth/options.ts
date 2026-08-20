import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { getServerEnv } from "@/server/config/env";
import { authenticateAdminLogin } from "@/server/auth/admin-login";

export function createAuthOptions(): NextAuthOptions {
  const env = getServerEnv();
  const secureCookies = env.NODE_ENV === "production";

  return {
    session: {
      strategy: "jwt",
      maxAge: 60 * 60 * 8,
      updateAge: 60 * 15,
    },
    jwt: {
      maxAge: 60 * 60 * 8,
    },
    useSecureCookies: secureCookies,
    cookies: {
      sessionToken: {
        name: `${secureCookies ? "__Secure-" : ""}next-auth.session-token`,
        options: {
          httpOnly: true,
          sameSite: "lax",
          path: "/",
          secure: secureCookies,
        },
      },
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
          recaptchaToken: {
            label: "reCAPTCHA token",
            type: "text",
          },
        },
        async authorize(rawCredentials, req) {
          const authOptions = req.headers
            ? { requestHeaders: req.headers }
            : {};
          const result = await authenticateAdminLogin(
            rawCredentials,
            authOptions,
          );

          if (!result.ok) {
            return null;
          }

          return result.admin;
        },
      }),
    ],
    callbacks: {
      async jwt({ token, user }) {
        if (user?.id) {
          token.sub = user.id;
        }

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
    secret: env.AUTH_SECRET,
  } satisfies NextAuthOptions;
}

export const authOptions = createAuthOptions();
