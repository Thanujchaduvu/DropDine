import { route } from "./auth.ts";
import { items, redis, restaurants, check } from "./db.ts";
import { label } from "./restaurants.ts";
import { z } from "zod";
export async function cart(id: number, checkout = false) {
	const counts = await redis.hgetall(`cart:${id}`);
	const rows = await items
		.find({ _id: { $in: Object.keys(counts) } })
		.toArray();
	if (!checkout && rows.length !== Object.keys(counts).length) {
		const valid = new Set(rows.map((i) => i._id));
		const missing = Object.keys(counts).filter((id) => !valid.has(id));
		if (missing.length) await redis.hdel(`cart:${id}`, ...missing);
	}
	if (checkout) {
		check(
			rows.length &&
				rows.length === Object.keys(counts).length &&
				rows.every((i) => i.available && i.restaurant === rows[0].restaurant),
			409,
			"Choose available items from one restaurant",
		);
		check(
			await restaurants.findOne({
				_id: rows[0].restaurant,
				status: "approved",
				available: true,
			}),
			409,
			"Restaurant closed",
		);
	}
	return rows.map((i) => ({
		...i,
		name: String(i.name),
		restaurant: String(i.restaurant),
		price: Number(i.price),
		qty: Number(counts[i._id]),
	}));
}
route("get", "/cart", "shop", async (u) => cart(u.id));
route("post", "/cart", "shop", async (u, b) => {
	const item = label.parse(b.item),
		qty = z.int().min(0).max(20).parse(b.qty);
	const key = `cart:${u.id}`;
	if (!qty)
		check(
			await redis.eval(
				"if redis.call('exists',KEYS[2])==1 then return 0 end;redis.call('hdel',KEYS[1],ARGV[1]);return 1",
				2,
				key,
				`lock:${u.id}`,
				item,
			),
			409,
			"Checkout in progress",
		);
	else {
		const d = await items.findOne({ _id: item, available: true });
		check(d, 409, "Item unavailable");
		const ok = await redis.eval(
			"if redis.call('exists',KEYS[2])==1 then return 0 end;local r=redis.call('get',KEYS[3]);if redis.call('hlen',KEYS[1])>0 and (r~=ARGV[3] or redis.call('hlen',KEYS[1])>=50) then return 0 end;redis.call('set',KEYS[3],ARGV[3],'EX',86400);redis.call('hset',KEYS[1],ARGV[1],ARGV[2]);redis.call('expire',KEYS[1],86400);return 1",
			3,
			key,
			`lock:${u.id}`,
			`store:${u.id}`,
			item,
			qty,
			d.restaurant,
		);
		check(ok, 409, "Finish checkout or clear the current cart first");
	}
	return cart(u.id);
});
