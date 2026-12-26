import { readFileSync } from "node:fs";
import {
	sql,
	redis,
	restaurants,
	items,
	categories,
	hash,
	roles,
	close,
	reviews,
} from "./db.ts";
export async function seed() {
	await sql.query(readFileSync(new URL("schema.sql", import.meta.url), "utf8"));
	const names = [
		"customer",
		"owner",
		"driver",
		"admin",
		"other",
		"owner2",
		"driver2",
	];
	const passwords = await Promise.all(names.map(() => hash("DropDine!42")));
	await sql.query(
		"insert into roles select unnest($1::text[]) on conflict do nothing",
		[roles],
	);
	await sql.query(
		"insert into permissions select * from unnest($1::text[],$2::text[]) on conflict do nothing",
		[roles, ["shop", "manage", "deliver", "admin"]],
	);
	const emails = names.map((n) => `${n}@dropdine.test`);
	await sql.query(
		"insert into users(email,password) select * from unnest($1::text[],$2::text[]) on conflict do nothing",
		[emails, passwords],
	);
	await sql.query(
		"insert into user_roles select id,r from users join unnest($1::text[],$2::text[]) t(e,r) on email=e on conflict do nothing",
		[emails, [...roles, ...roles.slice(0, 3)]],
	);
	const ids = Object.fromEntries(
		(
			await sql.query("select email,id from users where email=any($1)", [
				emails,
			])
		).rows.map((u) => [u.email, u.id]),
	);
	await Promise.all([
		restaurants.createIndex({ location: "2dsphere" }),
		restaurants.createIndex({ status: 1, _id: 1 }),
		restaurants.createIndex({ status: 1, cuisine: 1, rating: -1 }),
		restaurants.createIndex({
			status: 1,
			name: "text",
			cuisine: "text",
			keywords: "text",
		}),
		restaurants.createIndex({ owner: 1 }),
		items.createIndex({ restaurant: 1 }),
		categories.createIndex({ restaurant: 1 }),
		reviews.createIndex({ restaurant: 1 }),
	]);
	const data = [
		[
			"Meghana Foods",
			"Biryani, Andhra",
			"Chicken Dum Biryani",
			"Paneer Biryani",
		],
		[
			"Oven Story Pizza",
			"Pizza, Italian",
			"Margherita Pizza",
			"Farmhouse Pizza",
		],
		[
			"The Burger Club",
			"Burgers, American",
			"Classic Cheeseburger",
			"Crispy Veg Burger",
		],
		["Wok & Roll", "Chinese, Asian", "Hakka Noodles", "Chilli Garlic Noodles"],
		[
			"Spice Garden",
			"North Indian, Curries",
			"Butter Chicken",
			"Paneer Masala",
		],
		["Curry House", "Indian, Punjabi", "Chicken Curry", "Dal Makhani"],
		["Sugar Rush", "Desserts, Bakery", "Chocolate Doughnut", "Berry Doughnut"],
		["Sushi Zen", "Japanese, Sushi", "Salmon Roll", "Avocado Roll"],
		["Pasta Street", "Italian, Pasta", "Alfredo Pasta", "Pesto Pasta"],
		["Burger Barn", "Burgers, Fast Food", "Double Smash Burger", "Bean Burger"],
		["Napoli", "Pizza, Italian", "Basil Pizza", "Cheese Pizza"],
		["Delhi Kitchen", "North Indian, Indian", "Chicken Tikka", "Paneer Tikka"],
	];
	const docs = data.map(([name, cuisine, ...keywords], i) => ({
		_id: `r${String(i).padStart(2, "0")}`,
		name,
		cuisine,
		keywords,
		owner: ids[emails[i === 1 ? 5 : 1]],
		status: "approved",
		available: true,
		photo: i,
		rating: [4.8, 4.6, 4.7, 4.5][i % 4],
		minutes: [25, 30, 20, 35][i % 4],
		location: {
			type: "Point",
			coordinates: [77.624 + i * 0.003, 12.935 + i * 0.002],
		},
	}));
	const insert = (d: { _id: string; [key: string]: unknown }) => ({
		updateOne: {
			filter: { _id: d._id },
			update: { $setOnInsert: d },
			upsert: true,
		},
	});
	await restaurants.bulkWrite(docs.map(insert));
	await categories.bulkWrite(
		docs.map((d) =>
			insert({ _id: d._id, restaurant: d._id, name: "Bestsellers" }),
		),
	);
	await items.bulkWrite(
		docs.flatMap((d) =>
			d.keywords.map((name, j) =>
				insert({
					_id: d._id + j,
					restaurant: d._id,
					category: d._id,
					name,
					price: 299 - 50 * j,
					available: true,
					tags: j ? ["Veg"] : [],
					variants: ["Regular"],
					addons: [],
					customizations: [
						{ name: "Portion", options: [{ name: "Regular", priceDelta: 0 }] },
					],
				}),
			),
		),
	);
	await redis.incr("generation");
}
if (import.meta.main) await seed().finally(close);
