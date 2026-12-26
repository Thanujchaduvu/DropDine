import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { z } from "zod";
import { check, sql } from "./db.ts";
const {
	FIREBASE_API_KEY: apiKey,
	FIREBASE_AUTH_DOMAIN: authDomain,
	FIREBASE_PROJECT_ID: projectId,
	FIREBASE_APP_ID: appId,
} = process.env;
export const config =
	apiKey && authDomain && projectId && appId
		? { apiKey, authDomain, projectId, appId }
		: null;
const verifier = config ? getAuth(initializeApp({ projectId })) : null;
export const provider = {
	async verify(token: string) {
		check(
			verifier && config,
			503,
			"Google and phone sign-in need Firebase setup.",
		);
		const claims = await verifier.verifyIdToken(token).catch(() => null);
		check(
			claims && claims.auth_time > Date.now() / 1000 - 300,
			401,
			"Please sign in again.",
		);
		return {
			project: config.projectId,
			uid: claims.uid,
			method: claims.firebase.sign_in_provider,
			email: claims.email,
			verified: claims.email_verified,
			phone: claims.phone_number,
		};
	},
};
export async function exchange(body: unknown) {
	const { token } = z
		.object({ token: z.string().min(1).max(12000) })
		.parse(body);
	const c = await provider.verify(token);
	const google = c.method === "google.com";
	check(
		(google && c.verified) || c.method === "phone",
		401,
		"Use Google or phone verification.",
	);
	const email = google ? z.email().max(180).toLowerCase().parse(c.email) : null;
	const phone = google
		? null
		: z
				.string()
				.regex(/^\+[1-9]\d{7,14}$/)
				.parse(c.phone);
	const key = JSON.stringify([c.project, c.method, c.uid]);
	// A matching email alone must never grant access to an existing account.
	try {
		await sql.query(
			`with created as (
insert into users(external_id,email,phone) values($1,$2,$3)
on conflict(external_id) do nothing returning id)
insert into user_roles select id,'CUSTOMER' from created`,
			[key, email, phone],
		);
	} catch (e) {
		if ((e as { code?: string }).code === "23505")
			check(
				false,
				409,
				"This account already exists. Use your original sign-in method.",
			);
		throw e;
	}
	return key;
}
