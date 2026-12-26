import { config, exchange } from "./provider.ts";
import express from "express";
import jwt from "jsonwebtoken";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { sql, redis, check, hash } from "./db.ts";
const secret = process.env.JWT_SECRET || randomBytes(48).toString("hex");
if (
	process.env.NODE_ENV === "production" &&
	(!process.env.JWT_SECRET || secret.length < 32)
)
	throw Error("Configure JWT_SECRET");
export const api = express.Router();
api.use(
	async (req, res, next) => {
		const key = `rate:${req.ip}`,
			now = Date.now();
		const count = await redis.eval(
			"redis.call('zremrangebyscore',KEYS[1],0,ARGV[1]-60000); local n=redis.call('zcard',KEYS[1]); if n<240 then redis.call('zadd',KEYS[1],ARGV[1],ARGV[2]);redis.call('expire',KEYS[1],60) end;return n",
			1,
			key,
			now,
			randomUUID(),
		);
		check(Number(count) < 240, 429, "Try again later");
		res.set("Cache-Control", "no-store");
		next();
	},
	express.json({ limit: "24kb" }),
);
const lookup =
	"select id,coalesce(email,phone) as email,password,version,role,scope from users join user_roles on id=user_id join permissions using(role) where active and ";
export async function identity(token: string, kind = "access") {
	let c: jwt.JwtPayload;
	try {
		c = jwt.verify(token, secret) as jwt.JwtPayload;
	} catch {
		throw Object.assign(Error("Sign in again"), { status: 401 });
	}
	check(c.kind === kind, 401);
	const u = (await sql.query(`${lookup}id=$1`, [c.id])).rows[0];
	check(u && u.version === c.v, 401);
	return {
		id: Number(u.id),
		email: String(u.email),
		role: String(u.role),
		scope: String(u.scope),
		v: c.v,
		exp: Number(c.exp),
		jti: String(c.jti),
	};
}
type User = Awaited<ReturnType<typeof identity>>;
export const permissions = new Map([
	["shop", new Set(["shop", "history"])],
	["manage", new Set(["manage", "history"])],
	["deliver", new Set(["deliver", "history"])],
	["admin", new Set(["admin"])],
]);
export function route(
	method: "get" | "post" | "delete",
	path: string,
	scope: string,
	fn: (
		u: User,
		b: Record<string, unknown>,
		p: Record<string, string>,
	) => Promise<unknown>,
) {
	api[method](path, async (req, res) => {
		const user = await identity(
			req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1] || "",
		);
		check(permissions.get(user.scope)?.has(scope));
		res.json(
			(await fn(
				user,
				method === "get" ? req.query : req.body || {},
				req.params as Record<string, string>,
			)) ?? { ok: true },
		);
	});
}
const creds = z.object({
	email: z.email().max(180).toLowerCase(),
	password: z.string().min(10).max(128),
});
function tokens(u: {
	id: number;
	version?: number;
	v?: number;
	role: string;
	email: string;
}) {
	const sign = (kind: string, expiresIn: number) =>
		jwt.sign({ id: u.id, v: u.version ?? u.v, kind }, secret, {
			expiresIn,
			jwtid: randomUUID(),
		});
	return {
		access: sign("access", 900),
		refresh: sign("refresh", 604800),
		role: u.role,
		email: u.email,
	};
}
api.post("/signup", async (req, res) => {
	const { email, password } = creds.parse(req.body);
	await sql.query(
		"with u as (insert into users(email,password) values($1,$2) returning id) insert into user_roles select id,'CUSTOMER' from u",
		[email, await hash(password)],
	);
	res.json(tokens((await sql.query(`${lookup}email=$1`, [email])).rows[0]));
});
api.post("/login", async (req, res) => {
	const { email, password } = creds.parse(req.body);
	const u = (await sql.query(`${lookup}email=$1`, [email])).rows[0];
	const digest = await hash(password, u?.password?.split(":")[0]);
	check(
		u?.password &&
			timingSafeEqual(Buffer.from(digest), Buffer.from(u.password)),
		401,
		"Invalid credentials",
	);
	res.json(tokens(u));
});
for (const action of ["refresh", "logout"])
	api.post(`/${action}`, async (req, res) => {
		const u = await identity(req.body?.refresh, "refresh");
		check(await redis.set(`revoked:${u.jti}`, 1, "EX", 604800, "NX"), 401);
		res.json(action === "refresh" ? tokens(u) : { ok: true });
	});

api.get("/providers", (_req, res) => res.json(config));
api.post("/provider", async (req, res) => {
	const key = await exchange(req.body);
	const user = (await sql.query(`${lookup}external_id=$1`, [key])).rows[0];
	check(user, 403, "Account unavailable");
	res.json(tokens(user));
});
