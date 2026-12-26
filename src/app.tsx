import { Apply, Activate, PartnerChoices } from "./partners";
import { ProviderLogin } from "./provider";
import type { Dish, Restaurant, Page, Order } from "./types";
import { createRoot } from "react-dom/client";
import { useCallback, useEffect, useState, useRef } from "react";
import {
	MapPin,
	ChevronDown,
	Search,
	ShoppingBag,
	ReceiptText,
	UserRound,
	ArrowRight,
	ArrowLeft,
	Star,
	Clock3,
	Heart,
	X,
	SlidersHorizontal,
	Bike,
	Check,
	LogOut,
} from "lucide-react";
import { api, session, save, live } from "./api";
import { Staff } from "./staff";
import "@fontsource-variable/plus-jakarta-sans";
import "./style.css";
import "./dashboards.css";
export const brand = (
	<span className="brand">
		<img alt="" src="/logo.svg" />
		DropDine
	</span>
);
const categories = [
	"Biryani",
	"Pizza",
	"Burgers",
	"Chinese",
	"North Indian",
	"Indian",
	"Desserts",
	"Sushi",
	"Pasta",
	"Fast Food",
	"Italian",
	"Chicken",
];
const areas: Record<string, number[]> = {
	Koramangala: [77.624, 12.935],
	Indiranagar: [77.64, 12.978],
	"HSR Layout": [77.65, 12.911],
	Jayanagar: [77.58, 12.93],
};
const photo = (i: number) => `/${i}.jpg`;
const invite = location.hash.match(/^#activate=([0-9a-f]{64})$/)?.[1];
const activated = location.hash === "#approved";
if (invite || activated) window.history.replaceState(null, "", "/");
const stages: Record<string, [number, string]> = {
	PLACED: [1, "Waiting for the restaurant"],
	ACCEPTED: [2, "Restaurant accepted your order"],
	PREPARING: [2, "Your meal is being prepared"],
	READY_FOR_PICKUP: [3, "Ready for pickup"],
	ASSIGNED: [3, "Driver assigned"],
	CLAIMED: [3, "Driver confirmed pickup request"],
	PICKED_UP: [4, "On the way to you"],
	DELIVERED: [5, "Delivered"],
	REJECTED: [0, "Restaurant declined your order"],
};
function OrderProgress({ status }: { status: string }) {
	const [step, label] = stages[status] ?? [0, status];
	return (
		<div className="order-progress" role="status">
			<strong>{label}</strong>
			{step > 0 && (
				<>
					<progress aria-label="Order progress" value={step} max={5} />
					<div>
						{["Placed", "Kitchen", "Pickup", "En route", "Delivered"].map(
							(name, i) => (
								<span
									key={name}
									aria-current={step === i + 1 ? "step" : undefined}
								>
									{name}
								</span>
							),
						)}
					</div>
				</>
			)}
		</div>
	);
}
function App() {
	const [connection, setConnection] = useState("Connecting…");
	const [panel, show] = useState(
			invite ? "Set your password" : activated ? "Sign in" : "",
		),
		[notice, msg] = useState(
			activated ? "Account activated. Sign in with your work email." : "",
		),
		[area, setArea] = useState(localStorage.area || "Koramangala"),
		[query, search] = useState(""),
		[feed, setFeed] = useState<Page<Restaurant>>({ rows: [] }),
		[fast, speed] = useState(false),
		[rated, rate] = useState(false),
		[saved, saveOnly] = useState(false),
		[favs, like] = useState<string[]>(JSON.parse(localStorage.favs || "[]")),
		[store, select] = useState<Restaurant | null>(null),
		[menu, dishes] = useState<{
			rows: Dish[];
			feedback: { _id: string; text: string; rating: number }[];
		}>({ rows: [], feedback: [] }),
		[cart, basket] = useState<(Dish & { qty: number })[]>([]),
		[orders, history] = useState<Page<Order>>({ rows: [] }),
		[positions, track] = useState<Record<number, number[]>>({}),
		[tick, bump] = useState(0);
	const strip = useRef<HTMLDivElement>(null);
	const customer = !session || session.role === "CUSTOMER";
	const count = cart.reduce((s, r) => s + r.qty, 0),
		total = cart.reduce((s, r) => s + r.price * r.qty, 0);
	const params = new URLSearchParams({
		lng: String(areas[area][0]),
		lat: String(areas[area][1]),
	});
	if (query.trim()) params.set("search", query.trim());
	if (fast) params.set("fast", "1");
	if (rated) params.set("rating", "4.6");
	const url = `restaurants?${params}`;
	const refresh = useCallback(async () => {
		if (session && customer) history(await api("orders"));
		bump((x) => x + 1);
	}, [customer]);
	useEffect(() => {
		function fail(e: PromiseRejectionEvent) {
			msg(e.reason.message);
		}
		function handleEscape(e: KeyboardEvent) {
			if (e.key === "Escape") show("");
		}
		window.addEventListener("unhandledrejection", fail);
		window.addEventListener("keydown", handleEscape);
		if (session && customer) api("cart").then(basket);
		const stop = live(
			(e) => {
				if ("ready" in e) {
					setConnection("Live updates connected");
					refresh();
					return;
				}
				const xy = e.coordinates;
				if (xy) track((p) => ({ ...p, [e.id]: xy }));
				else {
					if (customer)
						msg(`Order #${e.id} · ${stages[e.status]?.[1] ?? e.status}`);
					refresh();
				}
			},
			() => {
				setConnection("Reconnecting… Updates may be delayed");
				track({});
			},
		);
		return () => {
			stop();
			window.removeEventListener("unhandledrejection", fail);
			window.removeEventListener("keydown", handleEscape);
		};
	}, [customer, refresh]);
	useEffect(() => {
		if (notice) {
			const t = setTimeout(() => msg(""), 4200);
			return () => clearTimeout(t);
		}
	}, [notice]);
	useEffect(() => {
		if (!customer) return;
		let stale = false;
		const t = setTimeout(async () => {
			const result = await api(url);
			if (!stale) setFeed(result);
		}, 180);
		return () => {
			stale = true;
			clearTimeout(t);
		};
	}, [customer, url]);
	function reveal(name: string) {
		show(session ? name : "Sign in");
	}
	async function view(r: Restaurant) {
		select(r);
		dishes(await api(`menus/${r._id}`));
		show("Menu");
	}
	function quantity(d: Dish) {
		const qty = cart.find((i) => i._id === d._id)?.qty || 0;
		const change = async (qty: number) => {
			if (!session) return show("Sign in");
			basket(await api("cart", { item: d._id, qty }));
		};
		return qty ? (
			<div className="qty">
				<button type="button" onClick={() => change(qty - 1)}>
					−
				</button>
				{qty}
				<button type="button" onClick={() => change(qty + 1)}>
					+
				</button>
			</div>
		) : (
			<button type="button" className="outline" onClick={() => change(1)}>
				Add +
			</button>
		);
	}
	const rows = feed.rows.filter((r) => !saved || favs.includes(r._id));
	const current = orders.rows.find(
		(o) => !["DELIVERED", "REJECTED"].includes(o.status),
	);
	const logout = async () => {
		try {
			await api("logout", { refresh: session.refresh });
		} finally {
			save(null);
			location.reload();
		}
	};
	return (
		<>
			<header>
				<nav>
					{brand}
					{!customer && (
						<span className="roleName">
							{session.role === "ADMIN"
								? "Admin"
								: session.role === "RESTAURANT_OWNER"
									? "Restaurant"
									: "Delivery partner"}
						</span>
					)}
					{customer && (
						<>
							<button
								type="button"
								className="location"
								onClick={() => show("Deliver to")}
							>
								<MapPin color="var(--orange)" />
								{area}
								<ChevronDown size={16} />
							</button>
							<label className="search">
								<Search />
								<input
									type="search"
									value={query}
									placeholder="Search for restaurants or dishes"
									onChange={(e) => search(e.target.value)}
								/>
							</label>
							<button
								type="button"
								aria-label="Orders"
								onClick={() => reveal("Orders")}
							>
								<ReceiptText />
								<span>Orders</span>
							</button>
							<button
								type="button"
								aria-label="Cart"
								onClick={() => reveal("Cart")}
							>
								<ShoppingBag />
								<span>Cart</span>
								{!!count && <b>{count}</b>}
							</button>
						</>
					)}
					<button
						type="button"
						className="account"
						onClick={() => show(session ? "Account" : "Sign in")}
					>
						<UserRound />
						{session
							? session.email.startsWith("+")
								? "Account"
								: session.email.split("@")[0]
							: "Sign in"}
					</button>
				</nav>
			</header>
			<main>
				{customer ? (
					<>
						{session && (
							<section className="personal">
								<div>
									<div className="kicker">Customer dashboard</div>
									<h2>
										{current
											? `Your order from ${current.store}`
											: "What would you like to eat?"}
									</h2>
								</div>
								<div className="actions">
									<button
										type="button"
										className="chip"
										onClick={() => show("Orders")}
									>
										<ReceiptText size={18} />
										{current ? `Track order #${current.id}` : "My orders"}
									</button>
									<button
										className="chip"
										type="button"
										onClick={() => {
											search("");
											saveOnly(true);
											speed(false);
											rate(false);
											document.getElementById("near")?.scrollIntoView();
										}}
									>
										<Heart size={17} />
										Saved restaurants
									</button>
								</div>
							</section>
						)}
						{!query && (
							<>
								<section className="hero">
									<div className="tag">
										<Bike size={19} /> FREE DELIVERY
									</div>
									<h1>
										Cravings, <em>delivered.</em>
									</h1>
									<p>Local favourites, straight to your doorstep.</p>
									<button
										type="button"
										className="primary"
										onClick={() =>
											document
												.getElementById("near")
												?.scrollIntoView({ behavior: "smooth" })
										}
									>
										Explore restaurants <ArrowRight size={18} />
									</button>
								</section>
								<div className="line">
									<h2>What’s on your mind?</h2>
									<div className="actions">
										{[-1, 1].map((n) => (
											<button
												type="button"
												key={n}
												className="round"
												aria-label={
													n === 1 ? "Next cuisines" : "Previous cuisines"
												}
												onClick={() =>
													strip.current?.scrollBy({
														left: n * 350,
														behavior: "smooth",
													})
												}
											>
												{n === 1 ? <ArrowRight /> : <ArrowLeft />}
											</button>
										))}
									</div>
								</div>
								<div className="categories" ref={strip}>
									{categories.map((c, i) => (
										<button
											type="button"
											key={c}
											onClick={() => {
												search(c);
												window.scrollTo(0, 0);
											}}
										>
											<img src={photo(i)} alt="" />
											{c}
										</button>
									))}
								</div>
							</>
						)}
						<div className="line near" id="near">
							<h2>
								{query ? `Results for “${query}”` : "Restaurants near you"}
							</h2>
							<div className="actions">
								{(
									[
										["Top rated", rated, rate, Star],
										["25 min or less", fast, speed, Clock3],
										["Saved", saved, saveOnly, Heart],
									] as const
								).map(([name, value, toggle, Icon]) => (
									<button
										type="button"
										className={value ? "chip active" : "chip"}
										key={name}
										onClick={() => toggle(!value)}
									>
										<Icon size={16} />
										{name}
									</button>
								))}
								<button
									type="button"
									className="chip"
									onClick={() => show("Filters")}
								>
									<SlidersHorizontal size={16} />
									Filters
								</button>
							</div>
						</div>
						<div className="grid">
							{rows.map((r) => (
								<article key={r._id}>
									<button
										type="button"
										className="card"
										onClick={() => view(r)}
									>
										<div className="cover">
											<img src={photo(r.photo)} alt="" />
											<small>
												<Clock3 size={14} />
												{r.available
													? `${r.minutes}–${r.minutes + 5} min`
													: "Closed"}
											</small>
										</div>
										<div className="line">
											<strong>{r.name}</strong>
											<b className="rating">
												<Star size={13} fill="currentColor" />
												{r.rating || "New"}
											</b>
										</div>
										<span>{r.cuisine}</span>
									</button>
									<button
										type="button"
										className="heart"
										aria-label={`Save ${r.name}`}
										onClick={() => {
											const list = favs.includes(r._id)
												? favs.filter((x) => x !== r._id)
												: [...favs, r._id];
											like(list);
											localStorage.favs = JSON.stringify(list);
										}}
									>
										<Heart
											size={18}
											fill={favs.includes(r._id) ? "var(--orange)" : "none"}
										/>
									</button>
								</article>
							))}
						</div>
						{!rows.length && (
							<p>No matching restaurants here. Try changing your filters.</p>
						)}
						{feed.next && (
							<button
								type="button"
								className="outline more"
								onClick={async () => {
									const more = await api(`${url}&after=${feed.next}`);
									setFeed({ ...more, rows: [...feed.rows, ...more.rows] });
								}}
							>
								Load more
							</button>
						)}
					</>
				) : (
					<Staff tick={tick} msg={msg} />
				)}
			</main>
			{panel && (
				<div className="back">
					<button
						type="button"
						aria-label="Dismiss"
						style={{ flex: 1 }}
						onClick={() => show("")}
					/>
					<aside role="dialog" aria-label={panel}>
						<div className="line">
							{brand}
							<button
								type="button"
								className="round"
								onClick={() => show("")}
								aria-label="Close"
							>
								<X />
							</button>
						</div>
						<h2>{panel === "Menu" && store ? store.name : panel}</h2>
						{panel === "Account" && (
							<>
								<p>{session.email}</p>
								<button type="button" className="outline" onClick={logout}>
									<LogOut />
									Sign out
								</button>
							</>
						)}
						{panel === "Set your password" && invite && (
							<Activate token={invite} />
						)}
						{panel === "Application submitted" && (
							<>
								<p>
									Your application is with the admin. If approved, you’ll
									receive a link to set your password at your work email.
								</p>
								<button
									type="button"
									className="primary"
									onClick={() => show("")}
								>
									Done
								</button>
							</>
						)}
						{(panel === "Restaurant application" ||
							panel === "Delivery application") && (
							<Apply
								show={show}
								restaurant={panel === "Restaurant application"}
							/>
						)}
						{["Sign in", "Sign up"].includes(panel) && (
							<>
								<PartnerChoices show={show} />
								<ProviderLogin />
							</>
						)}
						{["Sign in", "Sign up"].includes(panel) && (
							<form
								onSubmit={async (e) => {
									e.preventDefault();
									save(
										await api(
											panel === "Sign in" ? "login" : "signup",
											Object.fromEntries(new FormData(e.currentTarget)),
										),
									);
									location.reload();
								}}
							>
								<label>
									Email
									<input required name="email" type="email" />
								</label>
								<label>
									Password
									<input
										required
										name="password"
										minLength={10}
										type="password"
										placeholder="At least 10 characters"
									/>
								</label>
								<button type="submit" className="primary">
									{panel}
								</button>
								<button
									type="button"
									onClick={() =>
										show(panel === "Sign in" ? "Sign up" : "Sign in")
									}
								>
									{panel === "Sign in"
										? "Create an account"
										: "Back to sign in"}
								</button>
							</form>
						)}
						{panel === "Deliver to" &&
							Object.keys(areas).map((a) => (
								<button
									type="button"
									className="row"
									key={a}
									onClick={() => {
										localStorage.area = a;
										setArea(a);
										show("");
									}}
								>
									{a}, Bengaluru {area === a && <Check />}
								</button>
							))}
						{panel === "Filters" && (
							<>
								<label>
									<input
										type="checkbox"
										checked={fast}
										onChange={() => speed(!fast)}
									/>{" "}
									25 minutes or less
								</label>
								<label>
									<input
										type="checkbox"
										checked={rated}
										onChange={() => rate(!rated)}
									/>{" "}
									Rated 4.6+
								</label>
								<button
									type="button"
									className="outline"
									onClick={() => {
										rate(false);
										speed(false);
										saveOnly(false);
										search("");
										show("");
									}}
								>
									Clear all
								</button>
								<button
									type="button"
									className="primary"
									onClick={() => show("")}
								>
									Show restaurants
								</button>
							</>
						)}
						{panel === "Menu" && store && (
							<>
								<img className="banner" src={photo(store.photo)} alt="" />
								<p>
									{store.cuisine} · {store.minutes} min
								</p>
								{menu.rows.map((d) => (
									<div key={d._id} className="row">
										<strong>
											{d.name}
											<p>₹{d.price}</p>
										</strong>
										{store.available && d.available
											? quantity(d)
											: "Unavailable"}
									</div>
								))}
								{!!count && (
									<button
										type="button"
										className="primary"
										onClick={() => show("Cart")}
									>
										View cart · ₹{total}
									</button>
								)}
								{menu.feedback.map((f) => (
									<p key={f._id}>
										★ {f.rating} · {f.text}
									</p>
								))}
							</>
						)}
						{panel === "Cart" &&
							(count ? (
								<>
									{cart.map((d) => (
										<div className="row" key={d._id}>
											{d.name} · ₹{d.price * d.qty}
											{quantity(d)}
										</div>
									))}
									<p>Free delivery · Pay ₹{total} on delivery</p>
									<form
										onSubmit={async (e) => {
											e.preventDefault();
											await api("orders", {
												total,
												address:
													new FormData(e.currentTarget).get("address") +
													", " +
													area,
											});
											basket([]);
											await refresh();
											show("Orders");
										}}
									>
										<input
											name="address"
											placeholder={`Address in ${area}`}
											required
											minLength={5}
										/>
										<button type="submit" className="primary">
											Place order · ₹{total}
										</button>
									</form>
								</>
							) : (
								<p>Your cart is empty.</p>
							))}
						{panel === "Orders" && (
							<>
								<small role="status">{connection}</small>
								{!orders.rows.length && <p>No orders yet.</p>}
								{orders.rows.map((o) => (
									<section className="receipt" key={o.id}>
										{brand}
										<h3>
											{o.store} · #{o.id}
										</h3>
										<OrderProgress status={o.status} />
										<p>{o.address}</p>
										{o.items.map((i) => (
											<p key={i.item}>
												{i.qty} × {i.name} · ₹{i.price * i.qty}
											</p>
										))}
										<strong>
											₹{o.total} · {o.payment}
										</strong>
										{positions[o.id] && o.status !== "DELIVERED" && (
											<p>Driver GPS · {positions[o.id].join(", ")}</p>
										)}
										{o.status === "DELIVERED" && (
											<form
												onSubmit={async (e) => {
													e.preventDefault();
													const f = new FormData(e.currentTarget);
													await api(`reviews/${o.id}`, {
														rating: Number(f.get("rating")),
														text: f.get("text"),
													});
													msg("Review saved");
												}}
											>
												<select name="rating">
													{[5, 4, 3, 2, 1].map((n) => (
														<option key={n} value={n}>
															{n} stars
														</option>
													))}
												</select>
												<input name="text" placeholder="How was your meal?" />
												<button type="submit">Submit review</button>
											</form>
										)}
									</section>
								))}
								{orders.next && (
									<button
										type="button"
										onClick={async () => {
											const more = await api(
												`orders?after=${encodeURIComponent(orders.next ?? "")}`,
											);
											history({
												...more,
												rows: [...orders.rows, ...more.rows],
											});
										}}
									>
										Older orders
									</button>
								)}
							</>
						)}
					</aside>
				</div>
			)}
			{notice && <div className="toast">{notice}</div>}
		</>
	);
}
createRoot(document.getElementById("root") as HTMLElement).render(<App />);
