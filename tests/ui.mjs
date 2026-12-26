import "./isolate.ts";
import { once } from "node:events";
const { server, sub } = await import("../server/main.ts");
const { close } = await import("../server/db.ts");
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
	let customer;
	for (const width of [1440, 390]) {
		const page = await browser.newPage({
			viewport: { width, height: 960 },
			deviceScaleFactor: 0.65,
		});
		page.setDefaultTimeout(5000);
		await page.goto(origin);
		await page.locator("article").first().waitFor();
		await page.evaluate(() => document.fonts.ready);
		assert.equal(
			await page.evaluate(() => document.documentElement.scrollWidth),
			width,
		);
		await page.screenshot({ path: `check${width}.png` });
		await page.locator(".card").first().click();
		await page.getByText("Add +").first().click();
		await page.getByRole("button", { name: "Restaurant", exact: true }).click();
		await page.getByText("Restaurant application").waitFor();
		await page.getByText("Back to sign in").click();
		await page
			.getByRole("button", { name: "Delivery partner", exact: true })
			.click();
		await page.getByText("Delivery application").waitFor();
		await page.getByText("Back to sign in").click();
		await page.getByText("Continue with Google", { exact: false }).click();
		await page.getByRole("alert").waitFor();
		await page.getByText("Continue with phone").click();
		await page.locator("input[type=tel]").fill("+15555550123");
		await page.getByText("Send SMS code").click();
		await page.getByRole("alert").waitFor();
		await page.locator("input[name=email]").fill("customer@dropdine.test");
		await page.locator("input[name=password]").fill("DropDine!42");
		await page.locator("form .primary").click();
		await page
			.locator(".account")
			.getByText("customer")
			.or(page.getByRole("button", { name: "customer" }))
			.first()
			.waitFor();
		await page.getByText("Customer dashboard").waitFor();
		await page.locator(".card").first().click();
		await page.getByText("Add +").first().click();
		await page.getByText("View cart", { exact: false }).click();
		await page.getByText("−").click();
		await page.getByText("Your cart is empty.").waitFor();
		if (width === 390) customer = page;
		console.log("Customer flow passed", width);
	}

	for (const [account, heading] of [
		["owner", "Menu manager"],
		["driver", "Delivery assignments"],
		["admin", "Restaurant approvals"],
	]) {
		const page = await browser.newPage();
		page.setDefaultTimeout(5000);
		await page.goto(origin);
		await page.locator(".account").click();
		await page.locator("input[name=email]").fill(`${account}@dropdine.test`);
		await page.locator("input[name=password]").fill("DropDine!42");
		await page.locator("form .primary").click();
		await page.getByRole("heading", { name: heading }).waitFor();

		await page.evaluate(() => document.fonts.ready);
		await page.screenshot({ path: `check${account}.png` });
		assert.equal(await page.locator(".card").count(), 0);
		if (account === "owner") {
			await page.getByText("Order history").click();
			await page.getByText("Active orders").click();
			await page.locator("input[name=name]").first().waitFor();
			await customer.keyboard.press("Escape");
			await customer
				.getByRole("button", { name: "My orders", exact: true })
				.click();
			await customer.getByText("Live updates connected").waitFor();
			await customer.evaluate(async () => {
				const { access } = JSON.parse(sessionStorage.session);
				for (const [path, data] of [
					["cart", { item: "r000", qty: 2 }],
					["orders", { address: "Test Street", total: 598 }],
				]) {
					const result = await fetch(`/api/${path}`, {
						method: "POST",
						headers: {
							Authorization: `Bearer ${access}`,
							"Content-Type": "application/json",
						},
						body: JSON.stringify(data),
					});
					if (!result.ok) throw Error(await result.text());
				}
			});
			await customer
				.locator(".order-progress")
				.getByText("Waiting for the restaurant")
				.waitFor();
			await page
				.getByRole("button", { name: "Accept", exact: true })
				.first()
				.click();
			await customer
				.locator(".order-progress")
				.getByText("Restaurant accepted your order")
				.waitFor();
			console.log("Live restaurant to mobile customer update passed");
		}
		if (account === "driver") {
			await page.getByText("Trip history").click();
			await page.getByText("Current trip").click();
		}
		if (account === "admin") {
			const applicant = await browser.newPage();
			applicant.setDefaultTimeout(6500);
			const email = `${crypto.randomUUID()}@dropdine.test`;
			await applicant.goto(origin);
			await applicant.locator(".account").click();
			await applicant
				.getByRole("button", { name: "Delivery partner", exact: true })
				.click();
			for (const [field, value] of Object.entries({
				email,
				name: "Sample Driver",
				phone: "+919999999999",
				address: "Test city",
				detail: "Bike 1234",
				registration: "TEST-001",
			}))
				await applicant.locator(`input[name=${field}]`).fill(value);
			await applicant.getByText("Submit for review").click();
			await applicant.getByText("Application submitted").waitFor();
			await page
				.getByRole("button", { name: "Applications", exact: true })
				.click();
			const review = page.locator(".review").filter({ hasText: email });
			await review.getByRole("checkbox").check();
			await review.getByText("Approve and email").click();
			await review.getByText("Invited", { exact: false }).waitFor();
			const base = "http://127.0.0.1:18025/api/v1/";
			const list = await (await fetch(`${base}messages`)).json();
			const mail = list.messages.find((m) => m.To[0].Address === email);
			const body = (await (await fetch(`${base}message/${mail.ID}`)).json())
				.Text;
			await applicant.goto("about:blank");
			await applicant.goto(
				`${origin}/#activate=${body.match(/#activate=([a-f0-9]{64})/)[1]}`,
			);
			await applicant.locator("input[name=password]").fill("ExamplePass42!");
			await applicant.locator("input[name=confirm]").fill("ExamplePass42!");
			await applicant.getByText("Activate account").click();
			await applicant.locator("input[name=email]").fill(email);
			await applicant.locator("input[name=password]").fill("ExamplePass42!");
			await applicant.locator("form .primary").click();
			await applicant.getByText("Delivery assignments").waitFor();
			console.log("New partner onboarding passed");
			for (const name of [
				"Applications",
				"Restaurants",
				"Users",
				"Audit log",
				"Overview",
			])
				await page.getByRole("button", { name, exact: true }).click();
		}
		await page.setViewportSize({ width: 390, height: 844 });
		assert.equal(
			await page.evaluate(() => document.documentElement.scrollWidth),
			390,
		);
		await page.screenshot({ path: `check${account}mobile.png` });
		console.log(account, "dashboard passed");
	}
} finally {
	server.close();
	await sub.quit();
	await close();

	await browser.close();
}
