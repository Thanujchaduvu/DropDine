import type { Response } from "express";
import type { Document } from "mongodb";
import { z } from "zod";
import { route, api } from "./auth.ts";
import { check, redis, restaurants } from "./db.ts";
export const label = z.string().trim().min(1).max(90);
export const point = z.tuple([
	z.number().min(-180).max(180),
	z.number().min(-85).max(85),
]);
const profile = z.object({
	name: label,
	cuisine: label,
	available: z.boolean(),
	minutes: z.int().min(5).max(180),
	photo: z.int().min(0).max(11),
	location: z.object({ type: z.literal("Point"), coordinates: point }),
});
export async function owned(owner: number, _id: string) {
	const d = await restaurants.findOne({
		_id,
		owner,
		status: { $ne: "deleted" },
	});
	check(d);
	return d;
}
export async function invalidate() {
	await redis.incr("generation");
}
export async function cached(
	key: string,
	get: () => Promise<unknown>,
	res: Response,
) {
	const k = `cache:${await redis.get("generation")}:${key}`;
	const hit = await redis.get(k);
	res.set("X-Cache", hit ? "HIT" : "MISS");
	if (hit) return JSON.parse(hit);
	const value = await get();
	await redis.set(k, JSON.stringify(value), "EX", 120);
	return value;
}
api.get("/restaurants", async (req, res) => {
	const q = z
		.object({
			after: label.optional(),
			search: label.optional(),
			rating: z.coerce.number().optional(),
			fast: z.string().optional(),
			lng: z.coerce.number().optional(),
			lat: z.coerce.number().optional(),
		})
		.parse(req.query);
	res.json(
		await cached(
			JSON.stringify(q),
			async () => {
				const filter: Document = { status: "approved" };
				if (q.after) filter._id = { $gt: q.after };
				if (q.search) filter.$text = { $search: q.search };
				if (q.rating) filter.rating = { $gte: q.rating };
				if (q.fast) filter.minutes = { $lte: 25 };
				if (q.lng !== undefined)
					filter.location = {
						$geoWithin: {
							$centerSphere: [point.parse([q.lng, q.lat]), 8 / 6371],
						},
					};
				const rows = await restaurants
					.find(filter, { projection: { owner: 0 } })
					.sort({ _id: 1 })
					.limit(9)
					.toArray();
				return {
					rows: rows.slice(0, 8),
					next: rows.length > 8 ? rows[7]._id : null,
				};
			},
			res,
		),
	);
});
route("get", "/mine", "manage", async (u) =>
	restaurants.find({ owner: u.id, status: { $ne: "deleted" } }).toArray(),
);
route("post", "/restaurants", "manage", async (u, b) => {
	const _id = crypto.randomUUID();
	await restaurants.insertOne({
		...profile.parse(b),
		_id,
		owner: u.id,
		status: "pending",
		rating: 0,
	});
	return { _id };
});
route("post", "/restaurants/:id", "manage", async (u, b, p) => {
	await owned(u.id, p.id);
	await restaurants.updateOne(
		{ _id: p.id, owner: u.id },
		{ $set: profile.partial().parse(b) },
	);
	await invalidate();
});
route("delete", "/restaurants/:id", "manage", async (u, _b, p) => {
	await owned(u.id, p.id);
	await restaurants.updateOne(
		{ _id: p.id, owner: u.id },
		{ $set: { status: "deleted", available: false } },
	);
	await invalidate();
});
