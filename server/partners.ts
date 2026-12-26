import { randomBytes, createHash } from "node:crypto";
import nodemailer from "nodemailer";
import { z } from "zod";
import { api, route } from "./auth.ts";
import { sql, hash, check } from "./db.ts";

const field = z.string().trim().min(2).max(120);
const application = z.object({
	name: field,
	email: z.email().max(180).toLowerCase(),
	phone: z
		.string()
		.transform((v) => v.replace(/[ ()-]/g, ""))
		.pipe(z.string().regex(/^\+[1-9]\d{7,14}$/)),
	role: z.enum(["RESTAURANT_OWNER", "DELIVERY_PARTNER"]),
	address: field.min(5).max(250),
	detail: field,
	registration: field.min(4),
});
const digest = (value: string) =>
	createHash("sha256").update(value).digest("hex");
const env = process.env;
const local =
	!env.SMTP_HOST ||
	env.SMTP_HOST === "127.0.0.1" ||
	env.SMTP_HOST === "localhost";
const origin = env.APP_URL || "http://127.0.0.1:3000";
const mailer = nodemailer.createTransport({
	host: env.SMTP_HOST || "127.0.0.1",
	port: Number(env.SMTP_PORT || 11025),
	secure: env.SMTP_PORT === "465",
	requireTLS: !local,
	auth: env.SMTP_USER
		? { user: env.SMTP_USER, pass: env.SMTP_PASS }
		: undefined,
	connectionTimeout: 8000,
	socketTimeout: 15000,
});
api.post("/applications", async (req, res) => {
	const a = application.parse(req.body);
	const result = await sql.query(
		`insert into partner_applications(name,email,phone,role,address,detail,registration)
select $1,$2,$3,$4,$5,$6,$7 where not exists(select 1 from users where email=$2)
on conflict do nothing returning id`,
		[a.name, a.email, a.phone, a.role, a.address, a.detail, a.registration],
	);
	check(
		result.rowCount,
		409,
		"Use a different work email. This email already has an account or application.",
	);
	res.json({ ok: true });
});
route("get", "/admin/applications", "admin", async () => {
	const { rows } = await sql.query(
		`select id,name,email,phone,role,address,detail,registration,status,created_at,sent_at,expires_at from partner_applications where status in ('pending','approved') order by status desc,id desc`,
	);
	return { rows, local };
});
route("post", "/admin/applications/:id", "admin", async (u, b, p) => {
	const action = z.enum(["approve", "reject", "resend"]).parse(b.action);
	if (action !== "reject") {
		check(b.verified === true, 400, "Verify the details first.");
		check(
			(local && env.NODE_ENV !== "production") ||
				(!local && origin.startsWith("https://") && env.SMTP_FROM),
			503,
			"Configure outgoing email and the public HTTPS address.",
		);
	}
	const token = randomBytes(32).toString("hex");
	const key = action === "reject" ? null : digest(token);
	const result = await sql.query(
		`with decision as (
update partner_applications set status=case when $2='reject' then 'rejected' else 'approved' end,
reviewed_by=$3,reviewed_at=now(),invite_hash=$4,expires_at=case when $2='reject' then null else now()+interval '24 hours' end,sent_at=null
where id=$1 and (($2='approve' and status='pending') or ($2='resend' and status='approved') or ($2='reject' and status in ('pending','approved')))
and ($2='reject' or not exists(select 1 from users where users.email=partner_applications.email))
returning id,email,role), logged as (
insert into audit_logs(actor,action,target) select $3,'Partner '||$2,id::text from decision)
select * from decision`,
		[p.id, action, u.id, key],
	);
	const a = result.rows[0];
	check(a, 409, "Application already processed or email already in use.");
	if (!key) return;
	const role =
		a.role === "RESTAURANT_OWNER" ? "restaurant owner" : "delivery partner";
	try {
		await mailer.sendMail({
			from: env.SMTP_FROM || "DropDine <welcome@dropdine.test>",
			to: a.email,
			subject: "Your DropDine account is approved",
			text: `DropDine approved your ${role} application.\n\nLogin email: ${a.email}\nSet your password using this one-time link within 24 hours:\n${new URL(`/#activate=${token}`, origin).href}\n\nAfter setup, use your email and password to sign in to DropDine. If you did not apply, ignore this email.`,
		});
	} catch {
		check(
			false,
			502,
			"Approved, but email delivery failed. Check mail settings and resend the invitation.",
		);
	}
	await sql.query(
		"update partner_applications set sent_at=now() where id=$1 and invite_hash=$2",
		[a.id, key],
	);
	return { ok: true, local };
});
api.post("/activate", async (req, res) => {
	const { token, password } = z
		.object({
			token: z.string().regex(/^[a-f0-9]{64}$/),
			password: z.string().min(10).max(128),
		})
		.parse(req.body);
	const result = await sql.query(
		`with redeemed as (
update partner_applications set status='activated',invite_hash=null,expires_at=null
where invite_hash=$1 and status='approved' and expires_at>now() returning role,email),
created as (insert into users(email,password) select email,$2 from redeemed returning id,email)
insert into user_roles select created.id,redeemed.role from created join redeemed using(email) returning user_id`,
		[digest(token), await hash(password)],
	);
	check(
		result.rowCount,
		410,
		"This link expired or was already used. Ask the admin for a new invitation.",
	);
	res.json({ ok: true });
});
