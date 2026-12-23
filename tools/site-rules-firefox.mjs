// Run from the repository root with SF_FIREFOX_PATH and SF_GECKODRIVER_PATH set.
// Only the disposable copy has a driver. The profile, fixture and downloads are local.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as wait } from "node:timers/promises";

const { SF_FIREFOX_PATH, SF_GECKODRIVER_PATH } = process.env;
assert.ok(SF_FIREFOX_PATH && SF_GECKODRIVER_PATH, "Set SF_FIREFOX_PATH and SF_GECKODRIVER_PATH");
const temp = await mkdtemp(join(tmpdir(), "singlefile-sites-"));
const downloads = join(temp, "downloads");
const extension = join(temp, "extension");
const server = createServer((request, response) => {
	response.setHeader("Content-Type", "text/html; charset=utf-8");
	response.end("<!doctype html><title>Sample</title><nav>Outside article</nav>Outside article<article id=story><h1>Keep title</h1><section>Keep text<p class=lead>Nested match</p></section></article><footer>Unrelated footer</footer>");
});
const listen = server => new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve(server.address().port)));
const fixture = "http://127.0.0.1:" + await listen(server) + "/article";
const probe = createServer();
const port = await listen(probe);
probe.close();
const driver = spawn(SF_GECKODRIVER_PATH, ["--port", String(port)], { stdio: "ignore" });
let base = "http://127.0.0.1:" + port, session;
const elementKey = "element-6066-11e4-a52e-4f735466cecf";

async function request(path, data, method = data ? "POST" : "GET") {
	const response = await globalThis.fetch(base + path, {
		method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
	});
	const { value } = await response.json();
	assert.ok(response.ok, value?.message);
	return value;
}

async function until(read, description) {
	for (let attempt = 0; attempt < 150; attempt++) {
		const result = await read();
		if (result) {
			return result;
		}
		await wait(100);
	}
	throw new Error("Timeout waiting for " + description);
}

const js = (script, ...args) => request("/execute/sync", { script, args });
async function element(value, root = "") {
	const response = await request(root + "/element", { using: "css selector", value });
	return "/element/" + response[elementKey];
}

async function action(name) {
	await js("document.title='pending'; history.replaceState(null,'',location.pathname); location.hash=arguments[0]", name);
	const status = await until(() => js("return document.title!='pending' && document.title"), name);
	assert.equal(status, "done");
}

async function checkFile(count, fullArticles) {
	const files = await until(async () => {
		const names = (await readdir(downloads, { recursive: true })).filter(name => name.endsWith(".html"));
		return names.length == count && names;
	}, "download " + count);
	let articles = 0;
	for (const name of files) {
		assert.match(name, /^阅读\/文章\//);
		const html = await readFile(join(downloads, name), "utf8");
		assert.doesNotMatch(html, /Outside article|Unrelated footer/);
		assert.match(html, /Keep title/);
		if (html.includes("Keep text")) {
			articles++;
		}
	}
	assert.equal(articles, fullArticles);
}

async function checkFailure(name) {
	await js("document.querySelector('h1').remove()");
	await action(name);
	await until(() => js("const bar=document.querySelector('singlefile-error-bar'); return (bar?.shadowRoot || bar)?.textContent.includes('No page elements matched')"), "mismatch warning");
}

try {
	await mkdir(downloads);
	await mkdir(extension);
	for (const name of ["src", "lib", "manifest.json", "_locales"]) {
		await cp(name, join(extension, name), { recursive: true });
	}
	for (const [page, run] of [["src/core/bg/background.html", runBackground], ["src/ui/pages/options.html", runOptions]]) {
		const path = join(extension, page);
		await writeFile(path, (await readFile(path, "utf8")).replace("</body>", "<script type=\"module\" src=\"/" + run.name + ".js\"></script></body>"));
		await writeFile(join(extension, run.name + ".js"), "(" + run.toString() + ")(" + JSON.stringify(fixture) + ");");
	}
	await until(() => request("/status").catch(() => false), "geckodriver");
	const prefs = { "browser.download.folderList": 2, "browser.download.dir": downloads, "browser.download.useDownloadDir": true, "intl.locale.requested": "en-US" };
	session = await request("/session", { capabilities: { alwaysMatch: { browserName: "firefox", "moz:firefoxOptions": { binary: SF_FIREFOX_PATH, args: ["-headless"], prefs } } } });
	base += "/session/" + session.sessionId;
	await request("/moz/addon/install", { path: extension, temporary: true });
	const handle = await until(async () => (await request("/window/handles"))[2], "options to save a site rule");
	await request("/window", { handle });
	await until(() => js("return document.title=='Sample'"), "fixture");
	await action("save");
	await checkFile(1, 1);
	await action("sitePicker");
	const host = await element("html > .single-file-ui-element");
	const root = "/shadow/" + Object.values(await request(host + "/shadow"))[0];
	const input = await element("textarea", root);
	assert.equal(await request(input + "/property/value"), "article, p.lead");
	await request(input + "/clear", {});
	await request(await element("h1") + "/click", {});
	await request(await element("p") + "/click", {});
	assert.equal(await request(input + "/property/value"), "h1,\np.lead");
	await request(await element("footer button", root) + "/click", {});
	assert.equal(await request(input + "/property/value"), "h1");
	await request(await element(".primary", root) + "/click", {});
	await until(() => js("return document.querySelector('singlefile-rule-notice')?.textContent.includes('Rule saved')"), "rule confirmation");
	await action("save");
	await checkFile(2, 1);
	await checkFailure("save");
	await checkFile(2, 1);
	await request("/url", { url: fixture + "?auto" });
	await action("autosave");
	await checkFile(3, 1);
	await request("/url", { url: fixture + "?miss" });
	await checkFailure("autosave");
	await checkFile(3, 1);
	process.stdout.write("Firefox site rules passed (manual, picker, automatic and mismatch).\n");
} finally {
	if (session) {
		await request("", undefined, "DELETE").catch(() => {});
	}
	driver.kill();
	server.close();
	await rm(temp, { recursive: true, force: true });
}

/* global browser, document */
async function runOptions(url) {
	const form = document.querySelector("#siteRules form");
	document.querySelector("#siteRules").open = true;
	const submit = async selector => {
		const output = form.querySelector("output");
		output.textContent = "";
		form.elements.hostname.value = "127.0.0.1";
		form.elements.directory.value = "阅读/文章";
		form.elements.selector.value = selector;
		form.requestSubmit();
		while (!output.textContent) {
			await new Promise(resolve => globalThis.setTimeout(resolve, 50));
		}
		return output.textContent;
	};
	if (await submit("article[") == browser.i18n.getMessage("siteInvalidSelector") && await submit("article, p.lead") == browser.i18n.getMessage("siteRuleSaved")) {
		await browser.tabs.create({ url });
	}
}

function runBackground(url) {
	browser.tabs.create({ url: browser.runtime.getURL("src/ui/pages/options.html") });
	browser.tabs.onUpdated.addListener(async (id, change) => {
		if (!change.url?.startsWith(url + "#")) {
			return;
		}
		const action = change.url.split("#")[1];
		try {
			const key = "profile___Default_Settings__";
			const options = (await browser.storage.local.get(key))[key];
			Object.assign(options, { loadDeferredContent: false, removeFrames: true, autoSaveDelay: 0, autoSaveLoadOrUnload: false });
			if (action == "autosave") {
				await browser.tabs.sendMessage(id, { method: "content.init", autoSaveEnabled: true, options });
			} else {
				for (const file of ["/lib/single-file.js", "/lib/single-file-extension.js"]) {
					await browser.tabs.executeScript(id, { file });
				}
			}
			await browser.tabs.sendMessage(id, { method: "content." + action, options });
			await browser.tabs.executeScript(id, { code: "document.title='done'" });
		} catch (error) {
			await browser.tabs.executeScript(id, { code: "document.title=" + JSON.stringify(error.message) });
		}
	});
}
