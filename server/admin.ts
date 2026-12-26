import { prefix } from "./db.ts";
import { route } from "./auth.ts";
import { sql, restaurants, roles, audit, check, redis } from "./db.ts";
import { invalidate } from "./restaurants.ts";
import { z } from "zod";
route("get", "/admin", "admin", async () => {
	const [users, metrics, logs, stores] = await Promise.all([
		sql.query(
			"select id,coalesce(email,phone) as email,active,role from users join user_roles on id=user_id order by id",
		),
		sql.query(
			"select status,count(*),sum(total) amount from orders group by status",
		),
		sql.query("select * from audit_logs order by id desc limit 100"),
		restaurants.find({ status: { $ne: "deleted" } }).toArray(),
	]);
	return { users: users.rows, metrics: metrics.rows, logs: logs.rows, stores };
});
route("post", "/admin/users/:id", "admin", async (u, b, p) => {
	check(Number(p.id) !== u.id);
	const { active, role } = z
		.object({ active: z.boolean(), role: z.enum(roles) })
		.parse(b);
	check(
		(
			await sql.query(
				"with changed as (update users set active=$1,version=version+1 where id=$2 returning id) update user_roles set role=$3 from changed where user_id=changed.id",
				[active, p.id, role],
			)
		).rowCount,
	);
	await redis.publish(`${prefix}revoke`, p.id);
	await audit(u.id, `${role} active=${active}`, p.id);
});
route("post", "/admin/stores/:id", "admin", async (u, b, p) => {
	const status = z.enum(["approved", "suspended"]).parse(b.status);
	check(
		(
			await restaurants.updateOne(
				{ _id: p.id, status: { $ne: "deleted" } },
				{ $set: { status } },
			)
		).matchedCount,
	);
	await invalidate();
	await audit(u.id, status, p.id);
});
