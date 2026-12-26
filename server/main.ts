import { prefix } from "./db.ts";
import express from "express";
import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { ZodError } from "zod";
import { api, identity } from "./auth.ts";
import { redis } from "./db.ts";
import "./menus.ts";
import "./orders.ts";
import "./admin.ts";
import "./partners.ts";
export const app = express();
app.use("/api", api);
app.use(express.static("dist"));
app.use(((
	e: Error & { code?: string | number; status?: number },
	_req,
	res,
	_next,
) => {
	const status =
		e instanceof ZodError || e instanceof SyntaxError || e.code === "22P02"
			? 400
			: e.code === "23505" || e.code === 11000
				? 409
				: e.status || 500;
	if (status === 500) console.error(e);
	res.status(status).json({
		error:
			status === 500
				? "Service unavailable"
				: status === 400
					? "Check the submitted fields"
					: e.code
						? "Already exists"
						: e.message,
	});
}) as express.ErrorRequestHandler);
export const server = createServer(app);
const sockets = new WebSocketServer({
	server,
	path: "/live",
	maxPayload: 4096,
});
const clients = new Map<number, Map<WebSocket, string>>();
export const sub = redis.duplicate();
await sub.subscribe(`${prefix}orders`, `${prefix}revoke`);
sub.on("message", (channel, msg) => {
	if (channel === `${prefix}revoke`) {
		for (const ws of clients.get(Number(msg))?.keys() || []) ws.close();
		return;
	}
	const { to, event } = JSON.parse(msg);
	for (const [id, scope] of to)
		for (const [ws, role] of clients.get(id) || [])
			if (scope === role) ws.send(JSON.stringify(event));
});
sockets.on("connection", (ws) => {
	ws.on("error", () => ws.terminate());
	let timer = setTimeout(() => ws.close(), 5000);
	ws.once("message", async (msg) => {
		try {
			const u = await identity(msg.toString());
			if (ws.readyState !== 1) return;
			clearTimeout(timer);
			timer = setTimeout(
				() => ws.close(),
				Math.max(0, u.exp * 1000 - Date.now()),
			);
			const group = clients.get(u.id) || new Map<WebSocket, string>();
			clients.set(u.id, group);
			group.set(ws, u.scope);
			ws.on("close", () => {
				clearTimeout(timer);
				group.delete(ws);
				if (!group.size) clients.delete(u.id);
			});
			ws.send('{"ready":true}');
		} catch {
			ws.close();
		}
	});
});
if (import.meta.main)
	server.listen(Number(process.env.PORT || 3000), "127.0.0.1", () =>
		console.log("DropDine running"),
	);
