import "./isolate.ts";
import { test, after } from "node:test";
import assert from "node:assert/strict";
const { server, sub } = await import("../server/main.ts");
const { sql, close, redis, reviews } = await import("../server/db.ts");
const { permissions } = await import("../server/auth.ts");
const { transitions } = await import("../server/orders.ts");
import { once } from "node:events";
import WebSocket from "ws";
import type { AddressInfo } from "node:net";
server.listen(0, "127.0.0.1");
await once(server, "listening");
const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
const tokens: Record<string, string> = {};
async function call(
	path: string,
	user = "",
	data?: unknown,
	status = 200,
	method = data ? "POST" : "GET",
) {
	const res = await fetch(`http://${host}/api/${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${tokens[user]}`,
			"Content-Type": "application/json",
		},
		body: JSON.stringify(data),
	});
	const value = await res.json();
	assert.equal(res.status, status, `${user} ${path} ${JSON.stringify(value)}`);
	return { ...value, cache: res.headers.get("x-cache") };
}
const accounts = [
	"customer",
	"owner",
	"driver",
	"admin",
	"other",
	"owner2",
	"driver2",
];
for (const a of accounts)
	tokens[a] = (
		await call("login", "", {
			email: `${a}@dropdine.test`,
			password: "DropDine!42",
		})
	).access;
after(async () => {
	server.close();
	await sub.quit();
	await close();
});
test("permission sets and kitchen predecessors", () => {
	assert.equal(permissions.size, 4);
	assert.equal(permissions.get("admin")?.has("shop"), false);
	assert.equal(transitions.READY_FOR_PICKUP, "PREPARING");
});
test("role matrix and ownership", async () => {
	for (const [i, user] of accounts.slice(0, 4).entries()) {
		for (const [j, path] of ["cart", "mine", "location", "admin"].entries())
			if (i !== j) await call(path, user, j === 2 ? {} : undefined, 403);
	}
	const restricted = [
		["POST cart", "POST orders", "POST reviews/1"],
		[
			"GET mine/r00",
			"POST restaurants",
			"POST restaurants/r00",
			"DELETE restaurants/r00",
			"POST menus/r00",
			"DELETE menus/r00",
			"POST prepare/1",
		],
		["POST deliver/1"],
		["POST admin/stores/r00", "POST admin/users/1"],
	];
	for (const [role, paths] of restricted.entries())
		for (const [i, user] of accounts.slice(0, 4).entries())
			if (i !== role)
				for (const endpoint of paths) {
					const [method, path] = endpoint.split(" ");
					await call(path, user, undefined, 403, method);
				}
	await call("orders", "admin", undefined, 403);
	await call("menus/r00", "owner2", { name: "X" }, 403);
	await call("restaurants/r01", "owner", { available: false }, 403);
	await call("menus/r00", "owner", { _id: "r010", price: 1 }, 403);
	await call("cart", "", undefined, 401);
});
test("feed and menu invalidation, keyset pages", async () => {
	await call("restaurants/r00", "owner", { available: true });
	for (const path of ["restaurants", "menus/r00"]) {
		assert.equal((await call(path)).cache, "MISS");
		assert.equal((await call(path)).cache, "HIT");
	}
	const first = await call("restaurants"),
		second = await call(`restaurants?after=${first.next}`);
	assert.ok(
		second.rows.length &&
			second.rows.every((r: { id: number; _id: string }) => r._id > first.next),
	);
	await call("menus/r00", "owner", { _id: "r000", available: true });
	assert.equal((await call("menus/r00")).cache, "MISS");
});
test("redis cart to snapshots, websocket, nearby assignment, COD and private history", async (t) => {
	const ws = new WebSocket(`ws://${host}/live`);
	t.after(() => ws.terminate());
	await once(ws, "open");
	const ready = once(ws, "message");
	ws.send(tokens.customer);
	await ready;
	await call("location", "driver", {
		online: true,
		coordinates: [77.624, 12.935],
	});
	const place = async () => {
		await call("cart", "customer", { item: "r000", qty: 2 });
		const created = await call("orders", "customer", {
			address: "Test Street",
			total: 598,
		});
		return created.id;
	};
	const event = once(ws, "message", { signal: AbortSignal.timeout(5000) });
	const id = await place();
	assert.equal(JSON.parse((await event)[0].toString()).id, id);
	assert.equal(
		(await call("orders", "other")).rows.some(
			(r: { id: number; _id: string }) => r.id === id,
		),
		false,
	);
	await call(`prepare/${id}`, "owner2", { status: "ACCEPTED" }, 403);
	for (const status of ["ACCEPTED", "PREPARING", "READY_FOR_PICKUP"])
		await call(`prepare/${id}`, "owner", { status });
	await call(`deliver/${id}`, "driver2", { status: "CLAIMED" }, 403);
	for (const status of ["CLAIMED", "PICKED_UP", "DELIVERED"])
		await call(`deliver/${id}`, "driver", { status });
	await call("location", "driver", { online: false });
	await call(`reviews/${id}`, "other", { rating: 5, text: "ok" }, 403);
	await call(`reviews/${id}`, "customer", { rating: 5, text: "ok" });
	await reviews.deleteOne({ _id: String(id) });
	const ids = [id];
	for (let i = 0; i < 10; i++) ids.unshift(await place());
	const page = await call("orders", "customer");
	assert.deepEqual(
		page.rows.map((r: { id: number; _id: string }) => r.id),
		ids.slice(0, 10),
	);
	const old = (
		await call(`orders?after=${encodeURIComponent(page.next)}`, "customer")
	).rows[0];
	assert.equal(old.id, id);
	assert.equal((await call("orders?view=history", "owner")).rows[0].id, id);
	assert.equal((await call("orders?view=active", "owner")).rows.length, 10);
	assert.equal((await call("orders?view=active", "driver")).rows.length, 0);
	assert.equal(old.payment, "PAID");
	assert.equal(old.items[0].price, 299);
	assert.equal(old.items[0].name, "Chicken Dum Biryani");
	assert.equal(await redis.hlen(`cart:${old.user_id}`), 0);
	await sql.query("delete from payments where order_id=any($1)", [ids]);
	await sql.query("delete from order_items where order_id=any($1)", [ids]);
	await sql.query("delete from orders where id=any($1)", [ids]);
});

test("refresh tokens rotate and cannot be replayed", async () => {
	const pair = await call("login", "", {
		email: "other@dropdine.test",
		password: "DropDine!42",
	});
	const rotated = await call("refresh", "", { refresh: pair.refresh });
	await call("refresh", "", { refresh: pair.refresh }, 401);
	await call("logout", "", { refresh: rotated.refresh });
	await call("refresh", "", { refresh: rotated.refresh }, 401);
});
test("text and geographic discovery work together", async () => {
	const feed = await call("restaurants?search=Pizza&lng=77.624&lat=12.935");
	assert.ok(
		feed.rows.some((r: { id: number; _id: string }) => r._id === "r01"),
	);
});

test("verified providers create isolated customer accounts and honor suspension", async (t) => {
	const { provider } = await import("../server/provider.ts");
	const id = crypto.randomUUID();
	const email = `${id}@example.org`;
	const phone = `+1555${String(Math.floor(Math.random() * 10000000)).padStart(7, "0")}`;
	const claims = {
		project: "test",
		uid: id,
		method: "google.com",
		verified: false,
		email,
		phone,
	};
	t.mock.method(provider, "verify", async () => claims);
	const login = () => call("provider", "", { token: "test", role: "ADMIN" });
	await call("provider", "", { token: "test" }, 401);
	claims.verified = true;
	claims.email = "admin@dropdine.test";
	await call("provider", "", { token: "test" }, 409);
	claims.email = email;
	const first = await login();
	assert.equal(first.role, "CUSTOMER");
	assert.equal(first.email, email);
	assert.equal((await login()).email, email);
	await call("login", "", { email, password: "DropDine!42" }, 401);
	claims.method = "phone";
	const second = await login();
	assert.equal(second.email, phone);
	assert.equal(second.role, "CUSTOMER");
	await sql.query("update users set active=false where phone=$1", [phone]);
	await call("provider", "", { token: "test" }, 403);
});

test("partner review requires admin, verification, and a single-use emailed invitation", async () => {
	for (const role of ["RESTAURANT_OWNER", "DELIVERY_PARTNER"]) {
		const email = `${crypto.randomUUID()}@dropdine.test`;
		const password = "NewPartner!42";
		const details = {
			email,
			role,
			phone: "+919999999999",
			name: "Test applicant",
			address: "Test area",
			detail: "Sample details",
			registration: "TEST-100",
		};
		await call("applications", "", { ...details, role: "ADMIN" }, 400);
		await call("applications", "", details);
		await call("applications", "", details, 409);
		await call("login", "", { email, password }, 401);
		const queue = await call("admin/applications", "admin");
		const id = queue.rows.find((a: { email: string }) => a.email === email).id;
		const path = `admin/applications/${id}`;
		for (const user of ["owner", "driver", "customer"]) {
			await call("admin/applications", user, undefined, 403);
			await call(path, user, { action: "approve", verified: true }, 403);
		}
		await call(path, "admin", { action: "approve" }, 400);
		await call(path, "admin", { action: "approve", verified: true });
		await call("login", "", { email, password }, 401);
		async function invitation() {
			const inbox = "http://127.0.0.1:18025/api/v1/";
			const list = await (await fetch(`${inbox}messages`)).json();
			const mail = list.messages.find(
				(m: { To: { Address: string }[] }) => m.To[0].Address === email,
			);
			const body = (await (await fetch(`${inbox}message/${mail.ID}`)).json())
				.Text;
			assert.ok(body.includes(email) && !body.includes(password));
			return body.match(/#activate=([a-f0-9]{64})/)[1];
		}
		const first = await invitation();
		await sql.query(
			"update partner_applications set expires_at=now()-interval '1 minute' where id=$1",
			[id],
		);
		await call("activate", "", { token: first, password }, 410);
		await call(path, "admin", { action: "resend", verified: true });
		const token = await invitation();
		assert.notEqual(token, first);
		await call("activate", "", { token, password });
		await call("activate", "", { token, password }, 410);
		assert.equal((await call("login", "", { email, password })).role, role);
		await call(path, "admin", { action: "resend", verified: true }, 409);
	}
});
