import pg from "pg";
import { MongoClient, type Document } from "mongodb";
import { Redis } from "ioredis";
import { scrypt, randomBytes } from "node:crypto";
import { promisify } from "node:util";
export const sql = new pg.Pool({
	connectionString:
		process.env.PG_URL ||
		"postgres://postgres:local@localhost:55432/dropdine_pg",
});
export const mongo = new MongoClient(
	process.env.MONGO_URL || "mongodb://127.0.0.1:57017/dropdine_mongo",
);
export const redis = new Redis(
	process.env.REDIS_URL || "redis://127.0.0.1:56379",
);
const collection = (name: string) =>
	mongo.db().collection<Document & { _id: string }>(name);
export const restaurants = collection("restaurants"),
	items = collection("menu_items"),
	categories = collection("menu_categories"),
	reviews = collection("reviews");
export async function hash(
	password: string,
	salt = randomBytes(16).toString("hex"),
) {
	return (
		salt +
		":" +
		((await promisify(scrypt)(password, salt, 64)) as Buffer).toString("hex")
	);
}
export const roles = [
	"CUSTOMER",
	"RESTAURANT_OWNER",
	"DELIVERY_PARTNER",
	"ADMIN",
];
export async function close() {
	await Promise.all([mongo.close(), redis.quit(), sql.end()]);
}
export function check(
	value: unknown,
	status = 403,
	message = "Forbidden",
): asserts value {
	if (!value) throw Object.assign(new Error(message), { status });
}
export const audit = (user: number, action: string, target: string) =>
	sql.query("insert into audit_logs(actor,action,target) values($1,$2,$3)", [
		user,
		action,
		target,
	]);

export const prefix = process.env.CHANNEL_PREFIX || "";
