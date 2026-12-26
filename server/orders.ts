import { route } from "./auth.ts";
import { cart } from "./cart.ts";
import { sql, redis, check, restaurants, reviews } from "./db.ts";
import { invalidate, owned } from "./restaurants.ts";
import { publish, dispatch } from "./delivery.ts";
import { z } from "zod";
route("post", "/orders", "shop", async (u, b) => {
	const address = z.string().trim().min(5).max(240).parse(b.address);
	const lock = `lock:${u.id}`,
		nonce = crypto.randomUUID();
	check(
		await redis.set(lock, nonce, "EX", 60, "NX"),
		409,
		"Checkout in progress",
	);
	try {
		const rows = await cart(u.id, true);
		const total = rows.reduce((s, r) => s + r.qty * r.price, 0);
		check(total === b.total, 409, "Price changed. Refresh your cart.");
		const o = (
			await sql.query(
				`with placed as (insert into orders(user_id,restaurant_id,address,total) values($1,$2,$3,$4) returning *),
lines as (insert into order_items select id,x.* from placed,jsonb_to_recordset($5::jsonb) as x(_id text,name text,price int,qty int)),
pay as (insert into payments(order_id,amount) select id,total from placed)
select * from placed`,
				[u.id, rows[0].restaurant, address, total, JSON.stringify(rows)],
			)
		).rows[0];
		await redis.del(`cart:${u.id}`, `store:${u.id}`);
		await publish(o);
		return o;
	} finally {
		await redis.eval(
			"if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end",
			1,
			lock,
			nonce,
		);
	}
});
route("get", "/orders", "history", async (u, b) => {
	const scope =
		u.scope === "shop"
			? "user_id=$1"
			: u.scope === "deliver"
				? "partner=$1"
				: "restaurant_id=any($1)";
	const statusFilter =
		b.view === "active"
			? "and status not in ('DELIVERED','REJECTED')"
			: b.view === "history"
				? "and status in ('DELIVERED','REJECTED')"
				: "";
	const subject =
		u.scope === "manage"
			? await restaurants.distinct("_id", { owner: u.id })
			: u.id;
	const [time, id] = b.after
		? z.tuple([z.iso.datetime(), z.int()]).parse(JSON.parse(String(b.after)))
		: ["infinity", 0];
	const rows = (
		await sql.query(
			`with page as (select * from orders where ${scope} ${statusFilter} and (created_at,id)<($2,$3) order by created_at desc,id desc limit 11)
select page.*,p.status payment,json_agg(i) items from page join order_items i on page.id=i.order_id join payments p on page.id=p.order_id group by page.id,page.user_id,page.order_number,page.address,page.total,page.status,page.created_at,page.restaurant_id,page.partner,p.status order by page.created_at desc,page.id desc`,
			[subject, time, id],
		)
	).rows;
	const stores = new Map(
		(
			await restaurants
				.find({ _id: { $in: rows.map((o) => o.restaurant_id) } })
				.toArray()
		).map((r) => [r._id, r]),
	);
	for (const o of rows) {
		const r = stores.get(o.restaurant_id);
		o.store = r?.name;
		o.pickup = r?.location.coordinates;
	}
	return {
		rows: rows.slice(0, 10),
		next:
			rows.length > 10
				? JSON.stringify([rows[9].created_at, rows[9].id])
				: null,
	};
});
export const transitions = {
	ACCEPTED: "PLACED",
	REJECTED: "PLACED",
	PREPARING: "ACCEPTED",
	READY_FOR_PICKUP: "PREPARING",
};
route("post", "/prepare/:id", "manage", async (u, b, p) => {
	const o = (await sql.query("select * from orders where id=$1", [p.id]))
		.rows[0];
	check(o);
	await owned(u.id, o.restaurant_id);
	if (b.status === "MATCH" && o.status === "READY_FOR_PICKUP")
		return dispatch(o);
	const next = z
		.enum(["ACCEPTED", "REJECTED", "PREPARING", "READY_FOR_PICKUP"])
		.parse(b.status);
	const changed = (
		await sql.query(
			`with changed as (update orders set status=$1 where id=$2 and status=$3 returning *), cancel as (update payments set status='VOID' from changed where order_id=changed.id and changed.status='REJECTED') select * from changed`,
			[next, p.id, transitions[next]],
		)
	).rows[0];
	check(changed, 409, "Invalid transition");
	await publish(changed);
	if (next === "READY_FOR_PICKUP") await dispatch(changed);
	return changed;
});
route("post", "/reviews/:id", "shop", async (u, b, p) => {
	const o = (
		await sql.query(
			"select restaurant_id from orders where id=$1 and user_id=$2 and status='DELIVERED'",
			[p.id, u.id],
		)
	).rows[0];
	check(o);
	await reviews.insertOne({
		_id: p.id,
		restaurant: o.restaurant_id,
		...z
			.object({ rating: z.int().min(1).max(5), text: z.string().max(500) })
			.parse(b),
	});
	await invalidate();
});
