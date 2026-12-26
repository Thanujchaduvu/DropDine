import { Applications } from "./partners";
import {
	Activity,
	Bike,
	CheckCircle2,
	ChefHat,
	ClipboardList,
	Clock3,
	IndianRupee,
	LayoutDashboard,
	MapPin,
	Navigation,
	PackageCheck,
	ReceiptText,
	ShieldCheck,
	Store,
	Users,
	Utensils,
	History,
	BookOpen,
} from "lucide-react";
import type { Dish, Restaurant, Page, Order, Admin } from "./types";
import { useCallback, useEffect, useState } from "react";
import { session, api } from "./api";
const actions: Record<string, string[]> = {
	PLACED: ["ACCEPTED", "REJECTED"],
	ACCEPTED: ["PREPARING"],
	PREPARING: ["READY_FOR_PICKUP"],
	READY_FOR_PICKUP: ["MATCH"],
	ASSIGNED: ["CLAIMED"],
	CLAIMED: ["PICKED_UP"],
	PICKED_UP: ["DELIVERED"],
};
const labels: Record<string, string> = {
	ACCEPTED: "Accept",
	REJECTED: "Reject",
	PREPARING: "Start cooking",
	READY_FOR_PICKUP: "Ready for pickup",
	MATCH: "Find driver",
	CLAIMED: "Accept job",
	PICKED_UP: "Picked up",
	DELIVERED: "Cash received · Delivered",
};
const blank = {
	name: "",
	cuisine: "",
	minutes: 25,
	available: true,
	photo: 0,
	location: { type: "Point", coordinates: [77.624, 12.935] },
};
export function Staff({
	tick,
	msg,
}: {
	tick: number;
	msg: (s: string) => void;
}) {
	const admin = session.role === "ADMIN",
		driver = session.role === "DELIVERY_PARTNER";
	const [data, set] = useState<Admin | Page<Order>>(),
		[stores, list] = useState<Restaurant[]>([]),
		[id, choose] = useState("initial"),
		[menu, items] = useState<Dish[]>([]),
		[online, toggle] = useState(false);
	const [section, open] = useState("Overview");
	const endpoint = admin
		? "admin"
		: section === "History"
			? "orders?view=history"
			: "orders?view=active";
	const store = stores.find((r) => r._id === id) || blank;
	const load = useCallback(async () => {
		set(await api(endpoint));
		if (!admin && !driver) {
			const owned = await api("mine");
			list(owned);
			choose((previous) =>
				previous === "initial" ? owned[0]?._id || "" : previous,
			);
		}
	}, [admin, driver, endpoint]);
	async function change(path: string, b: unknown, method = "POST") {
		await api(path, b, method);
		await load();
		msg("Saved");
	}
	useEffect(() => {
		if (tick >= 0) load();
	}, [tick, load]);
	useEffect(() => {
		let stale = false;
		items([]);
		if (id && id !== "initial")
			api(`mine/${id}`).then((rows) => {
				if (!stale) items(rows);
			});
		return () => {
			stale = true;
		};
	}, [id]);
	useEffect(() => {
		if (!online) return;
		function send() {
			navigator.geolocation.getCurrentPosition(
				(p) =>
					api("location", {
						online: true,
						coordinates: [p.coords.longitude, p.coords.latitude],
					}),
				() => {
					toggle(false);
					msg("Allow location access to go online");
				},
				{ timeout: 10000 },
			);
		}
		send();
		const timer = setInterval(send, 20000);
		return () => {
			clearInterval(timer);
			api("location", { online: false });
		};
	}, [online, msg]);

	if (!data) return <p>Loading dashboard…</p>;
	if ("metrics" in data)
		return (
			<AdminDashboard
				data={data}
				reload={load}
				change={change}
				section={section}
				open={open}
			/>
		);
	const props = { rows: data.rows, section, open, change };
	return (
		<>
			{driver ? (
				<DriverDashboard {...props} online={online} toggle={toggle} />
			) : (
				<KitchenDashboard {...props} />
			)}
			{data.next && (
				<button
					type="button"
					onClick={async () => {
						const more = await api(
							`${endpoint}&after=${encodeURIComponent(data.next ?? "")}`,
						);
						set({ ...more, rows: [...data.rows, ...more.rows] });
					}}
				>
					Older orders
				</button>
			)}

			{!driver && (
				<div id="menu" className="editor">
					<section className="receipt">
						<h2>Menu manager</h2>
						<select
							aria-label="Choose restaurant"
							value={id}
							onChange={(e) => choose(e.target.value)}
						>
							<option value="">New restaurant</option>
							{stores.map((s) => (
								<option key={s._id} value={s._id}>
									{s.name} · {s.status}
								</option>
							))}
						</select>
						<form
							className="row profile"
							key={id}
							onSubmit={async (e) => {
								e.preventDefault();
								const b = Object.fromEntries(new FormData(e.currentTarget));
								const result = await api(`restaurants${id ? `/${id}` : ""}`, {
									...store,
									...b,
									minutes: Number(b.minutes),
									available: !!b.available,
									location: {
										type: "Point",
										coordinates: [Number(b.lng), Number(b.lat)],
									},
								});
								await load();
								if (result._id) choose(result._id);
								msg("Profile saved");
							}}
						>
							<label>
								Name
								<input name="name" defaultValue={store.name} required />
							</label>
							<label>
								Cuisine
								<input name="cuisine" defaultValue={store.cuisine} required />
							</label>
							<label>
								Minutes
								<input
									type="number"
									name="minutes"
									defaultValue={store.minutes}
								/>
							</label>
							{["lng", "lat"].map((n, i) => (
								<label key={n}>
									{n}
									<input
										type="number"
										step="any"
										name={n}
										defaultValue={store.location.coordinates[i]}
									/>
								</label>
							))}
							<label>
								<input
									type="checkbox"
									name="available"
									defaultChecked={store.available}
								/>
								Open
							</label>
							<button type="submit" className="outline">
								Save restaurant
							</button>
						</form>
						{id && (
							<>
								{[
									...menu,
									{ _id: "", available: true, name: "", price: undefined },
								].map((d) => (
									<form
										className="row"
										key={id + d._id}
										onSubmit={async (e) => {
											e.preventDefault();
											const form = e.currentTarget;
											const b = Object.fromEntries(new FormData(form));
											items(
												await api(`menus/${id}`, {
													_id: d._id,
													...b,
													price: Number(b.price),
													available: !!b.available,
												}),
											);
											if (!d._id) form.reset();
											msg("Menu updated");
										}}
									>
										<input
											name="name"
											required
											placeholder="Dish name"
											defaultValue={d.name}
										/>
										<input
											name="price"
											required
											type="number"
											min="1"
											placeholder="Price ₹"
											defaultValue={d.price}
										/>
										<label>
											<input
												type="checkbox"
												name="available"
												defaultChecked={d.available}
											/>
											Available
										</label>
										<button type="submit">
											{d._id ? "Save dish" : "Add dish"}
										</button>
										{d._id && (
											<button
												type="button"
												onClick={async () => {
													if (confirm("Delete dish?"))
														items(
															await api(
																`menus/${id}`,
																{ _id: d._id },
																"DELETE",
															),
														);
												}}
											>
												Remove
											</button>
										)}
									</form>
								))}
								<button
									type="button"
									onClick={async () => {
										if (confirm("Remove this restaurant?")) {
											await change(`restaurants/${id}`, {}, "DELETE");
											choose("");
										}
									}}
								>
									Delete restaurant
								</button>
							</>
						)}
					</section>
				</div>
			)}
		</>
	);
}
type NavigationProps = {
	section: string;
	open: (name: string) => void;
	change: (path: string, b: unknown) => Promise<void>;
};
type Board = NavigationProps & { rows: Order[] };
function AdminDashboard({
	reload,
	data,
	section,
	open,
	change,
}: NavigationProps & { data: Admin; reload: () => Promise<void> }) {
	const total = data.metrics.reduce((sum, m) => sum + Number(m.count), 0);
	const paid = data.metrics.find((m) => m.status === "DELIVERED")?.amount || 0;
	const pending = data.stores.filter((r) => r.status === "pending");
	return (
		<div className="console">
			<div className="rail">
				<div className="kicker">
					<ShieldCheck />
					Administration
				</div>
				{(
					[
						["Overview", LayoutDashboard],
						["Applications", ClipboardList],
						["Restaurants", Store],
						["Users", Users],
						["Audit log", History],
					] as const
				).map(([name, Icon]) => (
					<button
						type="button"
						key={name}
						aria-pressed={section === name}
						onClick={() => open(name)}
					>
						<Icon size={19} />
						{name}
					</button>
				))}
			</div>
			<div className="adminBody">
				<h1>{section === "Overview" ? "Platform overview" : section}</h1>
				{section === "Applications" && <Applications reload={reload} />}
				{section === "Overview" && (
					<>
						<div className="stats">
							{(
								[
									["Total orders", total, ReceiptText],
									[
										"Delivered sales",
										`₹${Number(paid).toLocaleString("en-IN")}`,
										IndianRupee,
									],
									["Restaurants", data.stores.length, Store],
									["Users", data.users.length, Users],
								] as const
							).map(([name, value, Icon]) => (
								<div className="box" key={name}>
									<Icon />
									<strong>{value}</strong>
									{name}
								</div>
							))}
						</div>
						<section className="box">
							<div className="line">
								<h2>Order activity</h2>
								<button
									type="button"
									className="outline"
									onClick={() => open("Applications")}
								>
									Review partners
								</button>
							</div>
							{data.metrics.length ? (
								data.metrics.map((m) => (
									<div className="activity" key={m.status}>
										<span>{m.status.replaceAll("_", " ").toLowerCase()}</span>
										<progress max={total} value={m.count} />
										<b>{m.count}</b>
									</div>
								))
							) : (
								<p>
									Order counts and sales will appear after the first checkout.
								</p>
							)}
						</section>
					</>
				)}
				{(section === "Overview" || section === "Restaurants") && (
					<section className="box">
						<h2>Restaurant approvals</h2>
						{section === "Overview" && (
							<div className="line">
								<p>{pending.length} awaiting review</p>
								<button
									type="button"
									className="outline"
									onClick={() => open("Restaurants")}
								>
									All restaurants
								</button>
							</div>
						)}
						{(section === "Overview" ? pending : data.stores).map((r) => (
							<div className="row" key={r._id}>
								<div className="actions">
									<img className="thumb" src={`/${r.photo}.jpg`} alt="" />
									{r.name}
								</div>
								<span className="badge">{r.status}</span>
								<button
									type="button"
									className="outline"
									onClick={() =>
										change(`admin/stores/${r._id}`, {
											status:
												r.status === "approved" ? "suspended" : "approved",
										})
									}
								>
									{r.status === "approved" ? "Suspend" : "Approve"}
								</button>
							</div>
						))}
					</section>
				)}
				{section === "Users" && (
					<section className="box">
						<h2>Roles and access</h2>
						{data.users.map((u) => (
							<div className="row" key={u.id}>
								{u.email}
								<select
									disabled={session.email === u.email}
									value={u.role}
									onChange={(e) =>
										change(`admin/users/${u.id}`, {
											...u,
											role: e.target.value,
										})
									}
								>
									{[
										"CUSTOMER",
										"RESTAURANT_OWNER",
										"DELIVERY_PARTNER",
										"ADMIN",
									].map((r) => (
										<option key={r}>{r}</option>
									))}
								</select>
								<button
									type="button"
									disabled={session.email === u.email}
									onClick={() =>
										change(`admin/users/${u.id}`, { ...u, active: !u.active })
									}
								>
									{u.active ? "Disable" : "Enable"}
								</button>
							</div>
						))}
					</section>
				)}
				{section === "Audit log" && (
					<section className="box">
						<h2>Recent changes</h2>
						{!data.logs.length && <p>No administrative changes yet.</p>}
						<table>
							<thead>
								<tr>
									<th>Time</th>
									<th>Actor</th>
									<th>Action</th>
									<th>Target</th>
								</tr>
							</thead>
							<tbody>
								{data.logs.map((l) => (
									<tr key={l.id}>
										<td>{new Date(l.created_at).toLocaleString()}</td>
										<td>{l.actor}</td>
										<td>{l.action}</td>
										<td>{l.target}</td>
									</tr>
								))}
							</tbody>
						</table>
					</section>
				)}
			</div>
		</div>
	);
}
function Ticket({
	o,
	driver,
	change,
}: {
	o: Order;
	driver: boolean;
	change: Board["change"];
}) {
	return (
		<div className="ticket">
			<div className="line">
				<b>#{o.id}</b>
				<span className="badge">
					{o.status.replaceAll("_", " ").toLowerCase()}
				</span>
			</div>
			<h3>{o.store}</h3>
			{driver && (
				<div className="route">
					<div>
						<Navigation size={18} />
						Pickup · {o.pickup[1].toFixed(4)}, {o.pickup[0].toFixed(4)}
					</div>
					<div>
						<MapPin size={18} />
						Drop-off · {o.address}
					</div>
				</div>
			)}
			<p>{o.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}</p>
			<b>
				₹{o.total} ·{" "}
				{o.payment === "PAID"
					? "Collected"
					: o.payment === "VOID"
						? "Cancelled"
						: "Cash on delivery"}
			</b>
			<div className="actions">
				{(actions[o.status] || [])
					.filter(
						(a) => driver === ["CLAIMED", "PICKED_UP", "DELIVERED"].includes(a),
					)
					.map((status) => (
						<button
							type="button"
							className="outline"
							key={status}
							onClick={() =>
								change((driver ? "deliver/" : "prepare/") + o.id, {
									status,
								})
							}
						>
							{labels[status]}
						</button>
					))}
			</div>
		</div>
	);
}
function KitchenDashboard({ rows, section, open, change }: Board) {
	const past = section === "History";
	const done = rows.filter((o) => ["DELIVERED", "REJECTED"].includes(o.status));
	return (
		<div className="kitchen">
			<div className="line">
				<div>
					<div className="kicker">
						<ChefHat />
						Restaurant dashboard
					</div>
					<h1>Live order queue</h1>
				</div>
				<a className="outline" href="#menu">
					<BookOpen size={18} />
					Menu manager
				</a>
			</div>
			<div className="switches">
				<button
					type="button"
					aria-pressed={!past}
					onClick={() => open("Overview")}
				>
					Active orders
				</button>
				<button
					type="button"
					aria-pressed={past}
					onClick={() => open("History")}
				>
					Order history
				</button>
			</div>
			{past ? (
				<div className="box">
					{!done.length && <p>No completed orders yet.</p>}
					{done.map((o) => (
						<Ticket key={o.id} driver={false} o={o} change={change} />
					))}
				</div>
			) : (
				<div className="lanes">
					{(
						[
							["New orders", ["PLACED"], ClipboardList, "No new orders"],
							[
								"In the kitchen",
								["ACCEPTED", "PREPARING"],
								Utensils,
								"Nothing cooking yet",
							],
							[
								"Pickup & delivery",
								["READY_FOR_PICKUP", "ASSIGNED", "CLAIMED", "PICKED_UP"],
								PackageCheck,
								"No orders for pickup",
							],
						] as const
					).map(([name, states, Icon, empty]) => {
						const list = rows.filter((o) =>
							states.some((state) => state === o.status),
						);
						return (
							<section key={name}>
								<div className="line">
									<h3>
										<Icon size={20} />
										{name}
									</h3>
									<b>{list.length}</b>
								</div>
								{list.length ? (
									list.map((o) => (
										<Ticket key={o.id} driver={false} o={o} change={change} />
									))
								) : (
									<div className="quiet">
										<Icon size={32} />
										{empty}
									</div>
								)}
							</section>
						);
					})}
				</div>
			)}
		</div>
	);
}
function DriverDashboard({
	rows,
	online,
	toggle,
	section,
	open,
	change,
}: Board & { online: boolean; toggle: (b: boolean) => void }) {
	const past = section === "History";
	const jobs = rows.filter((o) => (o.status === "DELIVERED") === past);
	return (
		<div className="driver">
			<div className="shift">
				<div>
					<div className="kicker">
						<Bike />
						Delivery partner
					</div>
					<h1>{online ? "You’re online" : "You’re offline"}</h1>
					<p>
						{online
							? "Sharing your location for nearby pickups."
							: "Go online to receive nearby delivery requests."}
					</p>
					<button
						type="button"
						className="primary"
						onClick={() => toggle(!online)}
					>
						<Activity size={18} />
						{online ? "Go offline" : "Go online"}
					</button>
				</div>
				<Bike className="ride" strokeWidth={1.25} />
			</div>
			<h2>Delivery assignments</h2>
			<div className="switches">
				<button
					type="button"
					aria-pressed={!past}
					onClick={() => open("Overview")}
				>
					<Navigation size={16} />
					Current trip
				</button>
				<button
					type="button"
					aria-pressed={past}
					onClick={() => open("History")}
				>
					<History size={16} />
					Trip history
				</button>
			</div>
			{jobs.length ? (
				jobs.map((o) => <Ticket key={o.id} o={o} driver change={change} />)
			) : (
				<div className="quiet box">
					{past ? <CheckCircle2 /> : <Clock3 />}
					{past ? "No completed deliveries yet" : "No active assignments"}
				</div>
			)}
		</div>
	);
}
