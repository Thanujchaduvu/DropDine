import { prefix } from "./db.ts";
import { route } from "./auth.ts";
import { point } from "./restaurants.ts";
import { redis, sql, restaurants, check } from "./db.ts";
import { z } from "zod";
export async function publish(
	o: {
		restaurant_id: string;
		id: number;
		user_id: number;
		partner: number | null;
		status: string;
	},
	coordinates?: number[],
) {
	const r = await restaurants.findOne({ _id: o.restaurant_id });
	await redis.publish(
		`${prefix}orders`,
		JSON.stringify({
			to: [
				[o.user_id, "shop"],
				[r?.owner, "manage"],
				[o.partner, "deliver"],
			],
			event: { id: o.id, status: o.status, coordinates },
		}),
	);
}
export async function dispatch(o: { restaurant_id: string; id: number }) {
	const r = await restaurants.findOne({ _id: o.restaurant_id });
	if (!r) return;
	const [x, y] = r.location.coordinates;
	const near = (await redis.call(
		"GEOSEARCH",
		"drivers",
		"FROMLONLAT",
		x,
		y,
		"BYRADIUS",
		12,
		"km",
		"ASC",
		"COUNT",
		100,
	)) as string[];
	if (!near.length) return;
	const alive = await redis.mget(...near.map((id) => `ping:${id}`));
	const ids = near.filter((_id, i) => alive[i]);
	if (!ids.length) return;
	const result = await sql.query(
		`with candidate as (select id from users join user_roles on user_id=id where active and role='DELIVERY_PARTNER' and id=any($1::int[]) and not exists(select 1 from orders where partner=users.id and status in ('ASSIGNED','CLAIMED','PICKED_UP')) order by array_position($1::int[],id) limit 1 for update of users skip locked)
update orders set partner=candidate.id,status='ASSIGNED' from candidate where orders.id=$2 and status='READY_FOR_PICKUP' returning orders.*`,
		[ids, o.id],
	);
	if (result.rowCount) await publish(result.rows[0]);
}
route("post", "/location", "deliver", async (u, b) => {
	const key = `ping:${u.id}`;
	if (!z.boolean().parse(b.online)) {
		await redis
			.multi()
			.del(key)
			.zrem("drivers", u.id)
			.zrem("seen", u.id)
			.exec();
		return;
	}
	const xy = point.parse(b.coordinates);
	const stale = await redis.zrangebyscore(
		"seen",
		0,
		Date.now() - 90000,
		"LIMIT",
		0,
		100,
	);
	const tx = redis.multi();
	if (stale.length) tx.zrem("drivers", ...stale).zrem("seen", ...stale);
	await tx
		.geoadd("drivers", ...xy, String(u.id))
		.zadd("seen", Date.now(), String(u.id))
		.expire("drivers", 120)
		.expire("seen", 120)
		.set(key, JSON.stringify(xy), "EX", 90)
		.exec();
	const job = (
		await sql.query(
			"select * from orders where partner=$1 and status in ('ASSIGNED','CLAIMED','PICKED_UP')",
			[u.id],
		)
	).rows[0];
	if (job) await publish(job, xy);
	return { online: true };
});
route("post", "/deliver/:id", "deliver", async (u, b, p) => {
	const next = z.enum(["CLAIMED", "PICKED_UP", "DELIVERED"]).parse(b.status);
	const old = {
		CLAIMED: "ASSIGNED",
		PICKED_UP: "CLAIMED",
		DELIVERED: "PICKED_UP",
	}[next];
	const o = (
		await sql.query(
			`with changed as (update orders set status=$1 where id=$2 and partner=$3 and status=$4 returning *), paid as (update payments set status='PAID' from changed where order_id=changed.id and changed.status='DELIVERED') select * from changed`,
			[next, p.id, u.id, old],
		)
	).rows[0];
	check(o);
	await publish(o);
	return o;
});
