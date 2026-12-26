import { api, route } from "./auth.ts";
import { cached, owned, label, invalidate } from "./restaurants.ts";
import { restaurants, items, check, reviews, categories } from "./db.ts";
import { z } from "zod";
const menu = (restaurant: string) => items.find({ restaurant }).toArray();
api.get("/menus/:id", async (req, res) => {
	const restaurant = req.params.id;
	res.json(
		await cached(
			`menu:${restaurant}`,
			async () => {
				check(
					await restaurants.findOne({ _id: restaurant, status: "approved" }),
					404,
					"Unavailable",
				);
				const [rows, groups, feedback] = await Promise.all([
					menu(restaurant),
					categories.find({ restaurant }).toArray(),
					reviews.find({ restaurant }).limit(20).toArray(),
				]);
				return { rows, groups, feedback };
			},
			res,
		),
	);
});
route("get", "/mine/:id", "manage", async (u, _b, p) => {
	await owned(u.id, p.id);
	return menu(p.id);
});
const dish = z.object({
	name: label,
	price: z.int().positive().max(10000),
	available: z.boolean(),
	category: label.optional(),
	tags: z.array(label).optional(),
	variants: z.array(label).optional(),
	addons: z.array(label).optional(),
	customizations: z.array(z.json()).optional(),
});
for (const method of ["post", "delete"] as const)
	route(method, "/menus/:id", "manage", async (u, b, p) => {
		await owned(u.id, p.id);
		const restaurant = p.id;
		if (b._id || method === "delete") {
			const f = { restaurant, _id: label.parse(b._id) };
			if (method === "delete") check((await items.deleteOne(f)).deletedCount);
			else
				check(
					(await items.updateOne(f, { $set: dish.partial().parse(b) }))
						.matchedCount,
				);
		} else
			await items.insertOne({
				...dish.parse(b),
				restaurant,
				_id: crypto.randomUUID(),
			});
		const rows = await menu(restaurant);
		await restaurants.updateOne(
			{ _id: restaurant },
			{ $set: { keywords: rows.map((i) => i.name) } },
		);
		await invalidate();
		return rows;
	});
