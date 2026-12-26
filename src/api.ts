import type { Session } from "./types";
export let session = JSON.parse(sessionStorage.getItem("session") || "null");
export function save(data: Session | null) {
	session = data;
	sessionStorage.setItem("session", JSON.stringify(data));
}
let refresh: Promise<void> | undefined;
export async function api(
	path: string,
	body?: unknown,
	method = body ? "POST" : "GET",
	retry = true,
) {
	const r = await fetch(`/api/${path}`, {
		method,
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${session?.access}`,
		},
		body: JSON.stringify(body),
	});
	if (r.status === 401 && session && retry && path !== "logout") {
		refresh ??= api("refresh", { refresh: session.refresh }, "POST", false)
			.then(save)
			.catch(() => {
				save(null);
				location.reload();
			})
			.finally(() => {
				refresh = undefined;
			});
		await refresh;
		return api(path, body, method, false);
	}
	const data = await r.json();
	if (!r.ok) throw Error(data.error);
	return data;
}
export function live(
	receive: (
		v: { ready: true } | { id: number; status: string; coordinates?: number[] },
	) => void,
	disconnected: () => void,
) {
	let ws: WebSocket,
		timer: number,
		done = false;
	function reconnect() {
		if (done) return;
		disconnected();
		timer = window.setTimeout(open, 1500);
	}
	async function open() {
		if (!session || done) return;
		if (
			JSON.parse(
				atob(
					session.access
						.split(".")[1]
						.replaceAll("-", "+")
						.replaceAll("_", "/"),
				),
			).exp *
				1000 <=
			Date.now()
		)
			try {
				await api(session.role === "ADMIN" ? "admin" : "orders");
			} catch {
				reconnect();
				return;
			}
		if (done || !session) return;
		ws = new WebSocket(
			(location.protocol === "https:" ? "wss://" : "ws://") +
				location.host +
				"/live",
		);
		ws.onopen = () => ws.send(session.access);
		ws.onmessage = (e) => {
			if (!done) receive(JSON.parse(e.data));
		};
		ws.onclose = reconnect;
	}
	open();
	return () => {
		done = true;
		clearTimeout(timer);
		ws?.close();
	};
}
