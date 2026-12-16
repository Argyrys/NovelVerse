import { auth } from "@/server/auth/auth";
import { toNextJsHandler } from "better-auth/next-js";

/** Better Auth handler: /api/auth/* (sign-up, sign-in, session, OAuth...). */
export const { GET, POST } = toNextJsHandler(auth.handler);
