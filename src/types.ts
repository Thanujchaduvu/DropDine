export interface Restaurant {
	_id: string;
	name: string;
	cuisine: string;
	photo: number;
	rating: number;
	minutes: number;
	available: boolean;
	status: string;
	location: { coordinates: number[] };
}
export interface Dish {
	_id: string;
	name: string;
	price: number;
	available: boolean;
}
export interface Order {
	id: number;
	store: string;
	status: string;
	address: string;
	total: number;
	payment: string;
	pickup: number[];
	items: (Dish & { item: string; qty: number })[];
}
export interface Page<T> {
	rows: T[];
	next?: string;
}
export interface Admin {
	metrics: { status: string; amount: string; count: string }[];
	users: { id: number; email: string; active: boolean; role: string }[];
	stores: Restaurant[];
	logs: {
		id: number;
		actor: number;
		action: string;
		target: string;
		created_at: string;
	}[];
}
export interface Session {
	access: string;
	refresh: string;
	role: string;
	email: string;
}
