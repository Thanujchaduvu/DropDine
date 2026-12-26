import { useState, useEffect, useCallback } from "react";
import { Bike, Store, Mail, RefreshCw } from "lucide-react";
import { api, save, session } from "./api";

type Show = { show: (panel: string) => void };
export function PartnerChoices({ show }: Show) {
	return (
		<div className="join">
			<b>Partner with DropDine</b>
			<div className="actions">
				<button type="button" onClick={() => show("Restaurant application")}>
					<Store size={18} />
					Restaurant
				</button>
				<button type="button" onClick={() => show("Delivery application")}>
					<Bike size={18} />
					Delivery partner
				</button>
			</div>
		</div>
	);
}
export function Apply({ show, restaurant }: Show & { restaurant: boolean }) {
	const [busy, set] = useState(false);
	return (
		<form
			onSubmit={async (e) => {
				e.preventDefault();
				set(true);
				try {
					await api("applications", {
						...Object.fromEntries(new FormData(e.currentTarget)),
						role: restaurant ? "RESTAURANT_OWNER" : "DELIVERY_PARTNER",
					});
					show("Application submitted");
				} finally {
					set(false);
				}
			}}
		>
			<p>
				Our admin will review your details. Once approved, you’ll receive a
				sign-in invitation by email.
			</p>
			<label>
				Full name
				<input
					name="name"
					autoComplete="name"
					required
					minLength={2}
					maxLength={120}
				/>
			</label>
			<label>
				Work email
				<input
					name="email"
					type="email"
					required
					placeholder="Use a separate email from your customer account"
				/>
			</label>
			<label>
				Mobile number with country code
				<input name="phone" type="tel" placeholder="+91 98765 43210" required />
			</label>
			<label>
				{restaurant ? "Restaurant name" : "Vehicle type and registration"}
				<input name="detail" minLength={2} required />
			</label>
			<label>
				{restaurant ? "Restaurant address" : "Delivery area and city"}
				<input name="address" minLength={5} maxLength={250} required />
			</label>
			<label>
				{restaurant
					? "Food business registration number"
					: "Driving licence number"}
				<input name="registration" required minLength={4} maxLength={120} />
			</label>
			<button className="primary" type="submit" disabled={busy}>
				Submit for review
			</button>
			<button type="button" onClick={() => show("Sign in")}>
				Back to sign in
			</button>
		</form>
	);
}
export function Activate({ token }: { token: string }) {
	const [busy, set] = useState(false);
	return (
		<form
			onSubmit={async (e) => {
				e.preventDefault();
				const form = new FormData(e.currentTarget);
				if (form.get("password") !== form.get("confirm"))
					throw Error("Passwords must match.");
				set(true);
				try {
					await api("activate", { token, password: form.get("password") });
					if (session) save(null);
					location.replace("/#approved");
					location.reload();
				} finally {
					set(false);
				}
			}}
		>
			<p>
				Choose a password for your approved DropDine account. Sign in with the
				email that received this invitation.
			</p>
			<label>
				New password
				<input
					name="password"
					type="password"
					minLength={10}
					maxLength={128}
					autoComplete="new-password"
					required
					placeholder="At least 10 characters"
				/>
			</label>
			<label>
				Confirm password
				<input
					name="confirm"
					type="password"
					required
					autoComplete="new-password"
				/>
			</label>
			<button className="primary" type="submit" disabled={busy}>
				Activate account
			</button>
		</form>
	);
}
interface Application {
	id: number;
	name: string;
	email: string;
	phone: string;
	role: string;
	address: string;
	detail: string;
	registration: string;
	status: string;
	created_at: string;
	sent_at: string | null;
	expires_at: string | null;
}
export function Applications({ reload }: { reload: () => Promise<void> }) {
	const [rows, set] = useState<Application[]>([]),
		[local, preview] = useState(false),
		[busy, lock] = useState(false),
		[notice, msg] = useState("");
	const load = useCallback(async () => {
		const result = await api("admin/applications");
		set(result.rows);
		preview(result.local);
	}, []);
	useEffect(() => {
		load();
	}, [load]);
	async function review(id: number, action: string, verified: boolean) {
		if (
			action === "reject" &&
			!confirm("Reject this application and cancel any invitation?")
		)
			return;
		lock(true);
		try {
			const result = await api(`admin/applications/${id}`, {
				action,
				verified,
			});
			msg(
				action === "reject"
					? "Application rejected"
					: result.local
						? "Invitation sent to the local inbox."
						: "Invitation submitted to the email server.",
			);
		} finally {
			lock(false);
			await Promise.all([load(), reload()]);
		}
	}
	return (
		<section className="box">
			<div className="line">
				<h2>Partner verification</h2>
				<button type="button" onClick={load}>
					<RefreshCw size={16} />
					Refresh
				</button>
			</div>
			{local && (
				<p>
					Local testing only. Invitations go to{" "}
					<a href="http://127.0.0.1:18025" target="_blank" rel="noreferrer">
						the test inbox
					</a>
					.
				</p>
			)}
			{notice && <p role="status">{notice}</p>}
			{!rows.length && <p>No applications awaiting review or activation.</p>}
			{rows.map((a) => {
				const restaurant = a.role === "RESTAURANT_OWNER";
				const pending = a.status === "pending";
				return (
					<form
						className="review"
						key={a.id + a.status}
						onSubmit={(e) => {
							e.preventDefault();
							review(
								a.id,
								pending ? "approve" : "resend",
								new FormData(e.currentTarget).has("verified"),
							);
						}}
					>
						<div className="line">
							<strong>{a.name}</strong>
							<span className="badge">
								{restaurant ? "Restaurant" : "Delivery partner"}
							</span>
						</div>
						<div>
							{restaurant ? "Business" : "Vehicle"} · {a.detail}
						</div>
						<div>{a.address}</div>
						<div>
							{restaurant ? "Registration" : "Licence"} · {a.registration}
						</div>
						<div>
							{a.phone} · {a.email}
						</div>
						<div>
							{pending
								? `Submitted ${new Date(a.created_at).toLocaleString()}`
								: !a.sent_at
									? "Approved · Email not confirmed"
									: Date.parse(a.expires_at || "") < Date.now()
										? "Invitation expired"
										: "Invited · Awaiting activation"}
						</div>
						<label>
							<input name="verified" type="checkbox" required /> I verified the
							contact and{" "}
							{restaurant ? "business registration" : "vehicle and licence"}{" "}
							details.
						</label>
						<div className="actions">
							<button className="outline" type="submit" disabled={busy}>
								<Mail size={16} />
								{pending ? "Approve and email" : "Resend invitation"}
							</button>
							<button
								type="button"
								disabled={busy}
								onClick={() => review(a.id, "reject", false)}
							>
								Reject
							</button>
						</div>
					</form>
				);
			})}
		</section>
	);
}
