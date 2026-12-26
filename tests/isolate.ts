import pg from "pg";
process.env.SMTP_HOST = "127.0.0.1";
process.env.SMTP_PORT = "11025";
process.env.SMTP_USER = "";
process.env.SMTP_FROM = "test@dropdine.test";
process.env.APP_URL = "http://127.0.0.1:3000";
const connectionString =
	"postgres://postgres:local@127.0.0.1:55432/dropdine_pg";
const setup = new pg.Client({ connectionString });
await setup.connect();
await setup.query("create schema if not exists dropdine_test");
await setup.end();
process.env.PG_URL = `${connectionString}?options=-csearch_path%3Ddropdine_test`;
process.env.MONGO_URL = "mongodb://127.0.0.1:57017/dropdine_test";
process.env.REDIS_URL = "redis://127.0.0.1:56379/14";
process.env.CHANNEL_PREFIX = "test:";
const { seed } = await import("../server/seed.ts");
await seed();

const { sql, redis } = await import("../server/db.ts");
// A previous interrupted test may leave an assignment and rate window behind.
await redis.del("rate:127.0.0.1");
await sql.query(`
delete from dropdine_test.payments where order_id in (select id from dropdine_test.orders where address='Test Street');
delete from dropdine_test.order_items where order_id in (select id from dropdine_test.orders where address='Test Street');
delete from dropdine_test.orders where address='Test Street';
`);
