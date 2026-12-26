import { initializeApp, getApps } from "firebase/app";
import {
	GoogleAuthProvider,
	initializeAuth,
	inMemoryPersistence,
	browserPopupRedirectResolver,
	RecaptchaVerifier,
	signInWithPhoneNumber,
	signInWithPopup,
	signOut,
	type UserCredential,
} from "firebase/auth";
import { api, save } from "./api";
export async function connect() {
	const config = await api("providers");
	if (!config) return null;
	const app = getApps()[0] ?? initializeApp(config);
	const auth = initializeAuth(app, {
		persistence: inMemoryPersistence,
		popupRedirectResolver: browserPopupRedirectResolver,
	});
	async function finish(result: UserCredential) {
		try {
			save(await api("provider", { token: await result.user.getIdToken() }));
		} finally {
			await signOut(auth);
		}
		location.reload();
	}
	return {
		google: async () =>
			finish(await signInWithPopup(auth, new GoogleAuthProvider())),
		send: async (phone: string, element: HTMLElement) => {
			const verifier = new RecaptchaVerifier(auth, element, {
				size: "invisible",
			});
			try {
				const pending = await signInWithPhoneNumber(auth, phone, verifier);
				return async (code: string) => finish(await pending.confirm(code));
			} finally {
				verifier.clear();
			}
		},
	};
}
