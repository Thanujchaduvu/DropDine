import { useState, useEffect, useRef } from "react";
import { Phone } from "lucide-react";
import type { connect } from "./firebase";
type Client = Awaited<ReturnType<typeof connect>>;
export function ProviderLogin() {
	const [client, set] = useState<Client>(),
		[phone, show] = useState(false),
		[busy, wait] = useState(false),
		[error, message] = useState(""),
		[confirm, challenge] = useState<(code: string) => Promise<void>>();
	const captcha = useRef<HTMLDivElement>(null);
	useEffect(() => {
		import("./firebase")
			.then((m) => m.connect())
			.then(set)
			.catch(() => set(null));
	}, []);
	const setup =
		"Google and phone sign-in need Firebase setup. Please use email for now.";
	async function run(fn: (c: NonNullable<Client>) => Promise<void>) {
		if (!client) return message(setup);
		wait(true);
		message("");
		try {
			await fn(client);
		} catch (e) {
			const code = (e as { code?: string }).code;
			message(
				code === "auth/invalid-verification-code"
					? "Incorrect code. Please try again."
					: code === "auth/popup-closed-by-user"
						? "Google sign-in cancelled."
						: code === "auth/too-many-requests"
							? "Too many attempts. Try again later."
							: code
								? "Verification failed. Please try again."
								: (e as Error).message,
			);
		} finally {
			wait(false);
		}
	}
	const disabled = busy || client === undefined;
	return (
		<div className="providers">
			<button
				className="outline"
				type="button"
				disabled={disabled}
				onClick={() => run((c) => c.google())}
			>
				<strong style={{ color: "#356bd6", fontSize: 20 }}>G</strong> Continue
				with Google
			</button>
			<button
				className="outline"
				type="button"
				disabled={disabled}
				onClick={() => {
					show(!phone);
					message("");
					challenge(undefined);
				}}
			>
				<Phone size={18} />
				{phone ? "Cancel phone sign-in" : "Continue with phone"}
			</button>
			{phone && (
				<form
					key={confirm ? "code" : "phone"}
					onSubmit={(e) => {
						e.preventDefault();
						const value = String(
							new FormData(e.currentTarget).get("value"),
						).trim();
						run(async (c) => {
							if (confirm) return confirm(value);
							if (captcha.current) {
								const verify = await c.send(
									value.replace(/[ ()-]/g, ""),
									captcha.current,
								);
								challenge(() => verify);
							}
						});
					}}
				>
					{confirm ? (
						<label>
							SMS verification code
							<input
								name="value"
								required
								inputMode="numeric"
								autoComplete="one-time-code"
								pattern="[0-9]{6}"
								placeholder="6-digit code"
							/>
						</label>
					) : (
						<>
							<label>
								Phone number with country code
								<input
									name="value"
									type="tel"
									required
									autoComplete="tel"
									placeholder="+91 98765 43210"
								/>
							</label>
							<small style={{ position: "static", boxShadow: "none" }}>
								By requesting a code you agree to share your number with Google
								for verification and abuse prevention. SMS rates may apply.
							</small>
						</>
					)}
					<button disabled={disabled} type="submit" className="outline">
						{busy ? "Please wait…" : confirm ? "Verify code" : "Send SMS code"}
					</button>
					{confirm && (
						<button
							type="button"
							disabled={busy}
							onClick={() => {
								challenge(undefined);
								message("");
							}}
						>
							Change number or resend
						</button>
					)}
				</form>
			)}
			<div ref={captcha} />
			{error && <p role="alert">{error}</p>}
			<p style={{ textAlign: "center" }}>or continue with email</p>
		</div>
	);
}
