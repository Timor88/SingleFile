/* eslint-disable no-console */
/* global process, URL, document, chrome */
import { testLinuxDo } from "./linux-do-e2e.mjs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { once } from "node:events";
import { cdp, getTargets, options } from "simple-cdp";

const chromePath = process.env.SF_CHROME_PATH;
assert.ok(chromePath, "Set SF_CHROME_PATH to the Chrome for Testing executable");
const extension = resolve(process.env.SF_EXTENSION_PATH || ".");
const profile = await mkdtemp(join(tmpdir(), "sf-sites-"));
const downloads = join(profile, "Downloads");
await mkdir(downloads);
await mkdir(join(profile, "Default"));
await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({
	download: { default_directory: downloads, prompt_for_download: false }
}));
const server = createServer((request, response) => {
	if (process.env.SF_E2E_DEBUG) { console.log(request.url); }
	const title = request.url.includes("missing") ? "" : "<h1>Keep title</h1>";
	response.setHeader("Content-Type", "text/html; charset=utf-8");
	response.end("<!doctype html><title>Local fixture</title><style>body{min-width:820px;margin:0}main{max-width:1100px;margin:auto}article{margin:0 310px 0 20px;text-align:left}</style><main><nav>Outside article</nav>Outside article<article id=story>" + title +
		"<section>Keep text<p class=lead>Nested match</p></section></article><footer>Unrelated footer</footer></main>");
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port + "/sample";
const secondUrl = url.replace("127.0.0.1", "articles.test");
const child = spawn(chromePath, [
	"--headless=new", "--no-proxy-server", "--host-resolver-rules=MAP articles.test 127.0.0.1, MAP linux.do ~NOTFOUND", "--disable-background-networking", "--user-data-dir=" + profile, "--remote-debugging-port=0",
	"--load-extension=" + extension, "--disable-extensions-except=" + extension,
	"--window-size=1250,860", "--window-position=-10000,-10000", "--no-first-run",
	"--no-default-browser-check", "--disable-background-timer-throttling", "about:blank"
], { stdio: ["ignore", "ignore", "pipe"] });
let stderr = "";
child.stderr.on("data", data => stderr = (stderr + data).slice(-1500));
options.commandMaxTime = 45000;

async function until(check, description) {
	for (let count = 0; count < 150; count++) {
		const value = await check();
		if (value) {
			return value;
		}
		await wait(100);
	}
	throw new Error("Timeout: " + description);
}

async function evaluate(session, expression) {
	const { result, exceptionDetails } = await cdp.Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true }, session);
	if (exceptionDetails) {
		throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
	}
	return result.value;
}

async function openPage(url) {
	const { targetId } = await cdp.Target.createTarget({ url: "about:blank" });
	const { sessionId } = await cdp.Target.attachToTarget({ targetId, flatten: true });
	await cdp.Page.enable({}, sessionId);
	const nav = await cdp.Page.navigate({ url }, sessionId);
	assert.ok(!nav.errorText, JSON.stringify(nav));
	await until(async () => {
		const state = await evaluate(sessionId, "[location.href,document.readyState,document.title]");
		if (process.env.SF_E2E_DEBUG) {
			console.log(state);
		}
		return state[0] == url && state[1] == "complete";
	}, url);
	return sessionId;
}

async function click(session, { x, y }, modifiers = 0) {
	for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
		await cdp.Input.dispatchMouseEvent({ x, y, modifiers, button: "left", clickCount: 1, type }, session);
	}
}

const files = async () => (await readdir(downloads, { recursive: true })).filter(name => name.endsWith(".html"));
const seen = new Set();
async function verifyDownload(expectArticle, tab) {
	const filename = await until(async () => (await files()).find(name => !seen.has(name)), "saved HTML");
	assert.match(filename, /^阅读\/文章\//);
	const html = await readFile(join(downloads, filename), "utf8");
	assert.match(html, /Keep title/);
	assert.equal(html.includes("Keep text"), expectArticle);
	assert.equal(html.includes("Nested match"), expectArticle);
	assert.doesNotMatch(html, /Outside article|Unrelated footer|singlefile-rule-notice/);
	const offline = await openPage(pathToFileURL(join(downloads, filename)).href);
	const layout = "(() => {const el=document.querySelector('article'); const r=el.getBoundingClientRect();return [Math.round(r.left-(document.documentElement.clientWidth-r.right)),getComputedStyle(el).textAlign]})()";
	assert.deepEqual(await evaluate(offline, layout), [0, "left"]);
	assert.equal((await evaluate(tab, layout))[0], -290);
	await cdp.Page.bringToFront({}, tab);
	seen.add(filename);
	console.log("PASS centered offline column, original alignment and live page unchanged", filename);
}

function readPicker(selector, operation) {
	const root = chrome.dom.openOrClosedShadowRoot(document.querySelector("html > div.single-file-ui-element"));
	const field = root.querySelector(selector);
	if (operation == "checked") {
		return field.checked;
	}
	if (operation == "clear") {
		field.value = "";
		field.dispatchEvent(new globalThis.Event("input"));
	} else if (operation == "center") {
		const rect = field.getBoundingClientRect();
		return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
	}
	return field.value;
}

try {
	const port = await until(async () => (await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "")).split("\n")[0], "Chrome port");
	options.apiUrl = "http://127.0.0.1:" + port;
	const worker = await until(async () => (await getTargets()).find(target => target.type == "service_worker" && target.url.endsWith("/lib/single-file-extension-background.js")), "extension");
	const id = new URL(worker.url).hostname;
	console.log("Loaded", (await cdp.Browser.getVersion()).product, id);
	const settings = await openPage("chrome-extension://" + id + "/src/ui/pages/options.html");
	const run = expression => evaluate(settings, expression);
	await until(() => run("document.querySelector('#profileNamesInput').length"), "options");
	const message = data => run("chrome.runtime.sendMessage(" + JSON.stringify(data) + ")");
	async function submit(selector, hostname = url, directory = "阅读/文章", linuxDo = false, maxFloor = "") {
		await run(`(() => {
			document.querySelector("#siteRules").open=true;
			const f=document.querySelector("#siteRules form");
			f.elements.hostname.value=${JSON.stringify(hostname)};
			f.elements.hostname.dispatchEvent(new Event("input"));
			if (${linuxDo}) {
				if (f.elements.linuxDo.parentElement.hidden) throw new Error("Linux DO option hidden");
				f.elements.linuxDo.click();
				if (f.elements.linuxDoMaxFloor.disabled) throw new Error("Floor limit disabled");
				f.elements.linuxDoMaxFloor.value=${JSON.stringify(maxFloor)};
			}
			f.elements.directory.value=${JSON.stringify(directory)};
			f.elements.selector.value=${JSON.stringify(selector)};
			f.elements.selector.dispatchEvent(new Event("input"));
			if (f.elements.centerContent.checked || f.elements.centerContent.disabled) throw new Error("Unexpected centering default");
			if (f.elements.selector.value==="article, p.lead") f.elements.centerContent.click();
			f.querySelector("output").textContent="";
			f.requestSubmit();
		})()`);
		return until(() => run("document.querySelector('#siteRules output').textContent"), "form response");
	}
	assert.equal(await submit("article["), await run("chrome.i18n.getMessage('siteInvalidSelector')"));
	assert.equal(await submit("article, p.lead"), await run("chrome.i18n.getMessage('siteRuleSaved')"));
	console.log("PASS invalid CSS rejected and site rule stored");
	for (const width of [320, 347, 640]) {
		await cdp.Emulation.setDeviceMetricsOverride({ width, height: 850, deviceScaleFactor: 1, mobile: false }, settings);
		const layout = await run(`(() => {
			const section = document.querySelector("#siteRules");
			const icons = [...section.querySelectorAll(".site-list button")];
			const actions = [...section.querySelectorAll("form button")];
			const aligned = buttons => buttons.length === 2 && buttons[0].getBoundingClientRect().top === buttons[1].getBoundingClientRect().top;
			return {
				fits: section.scrollWidth <= section.clientWidth,
				icons: aligned(icons) && icons.every(b => b.querySelector("svg") && b.title && b.getAttribute("aria-label")),
				singleLine: aligned(actions) && actions.every(b => {
					const range = document.createRange();
					range.selectNodeContents(b);
					return range.getClientRects().length === 1;
				})
			};
		})()`);
		assert.deepEqual(layout, { fits: true, icons: true, singleLine: true }, "Rule buttons at " + width + "px");
	}
	await cdp.Emulation.clearDeviceMetricsOverride({}, settings);
	console.log("PASS horizontal rule buttons in narrow and wide panels");
	const tab = await openPage(url);
	const tabId = await run("chrome.tabs.query({}).then(t=>t.find(x=>x.url==" + JSON.stringify(url) + ").id)");
	const scripts = ["lib/single-file.js", "lib/single-file-extension.js"];
	await run("chrome.scripting.executeScript(" + JSON.stringify({ target: { tabId }, files: scripts }) + ").then(()=>true)");
	const profileOptions = await message({ method: "tabs.getOptions", url });
	const send = method => run("chrome.tabs.sendMessage(" + tabId + "," + JSON.stringify({ method, options: { ...profileOptions, tabId, loadDeferredContent: false } }) + ")");
	await send("content.save");
	await verifyDownload(true, tab);
	await send("content.sitePicker");
	const picker = (selector, op = "value") => run("chrome.scripting.executeScript({target:{tabId:" + tabId + "},func:" + readPicker.toString() + ",args:" + JSON.stringify([selector, op]) + "}).then(r=>r[0].result)");
	assert.equal(await picker("textarea"), "article, p.lead");
	assert.equal(await picker("input[name=centerContent]", "checked"), true);
	await picker("textarea", "clear");
	for (const selector of ["h1", "p"]) {
		await click(tab, await evaluate(tab, "(() => {const r=document.querySelector('" + selector + "').getBoundingClientRect();return {x:r.x+30,y:r.y+r.height/2}})()"));
	}
	assert.equal(await picker("textarea"), "h1,\np.lead");
	await click(tab, await picker("footer button", "center"));
	assert.equal(await picker("textarea"), "h1");
	await click(tab, await evaluate(tab, "(() => {const r=document.querySelector('p').getBoundingClientRect();return {x:r.x+30,y:r.y+r.height/2}})()"), 8);
	assert.equal(await picker("textarea"), "h1,\nsection");
	await click(tab, await picker("footer button", "center"));
	await click(tab, await picker(".primary", "center"));
	await until(() => evaluate(tab, "!!document.querySelector('singlefile-rule-notice')"), "save confirmation");
	assert.equal((await message({ method: "config.getSiteRules" }))[0].selector, "h1");
	console.log("PASS picker multi-select, Shift parent selection, undo and persistence");
	await send("content.save");
	await verifyDownload(false, tab);
	const warning = await run("chrome.i18n.getMessage('siteNoMatch')");
	async function verifyMismatch() {
		await until(() => evaluate(tab, "(()=>{const b=document.querySelector('singlefile-error-bar');return (b?.shadowRoot||b)?.textContent.includes(" + JSON.stringify(warning) + ")})()"), "no-match alert");
		assert.equal((await files()).length, seen.size);
		console.log("PASS no match reported without saving a file");
	}
	await evaluate(tab, "document.querySelector('h1').remove()");
	await send("content.save");
	await verifyMismatch();
	const tabsData = await message({ method: "tabsData.get" });
	tabsData[tabId] = { autoSave: true };
	await message({ method: "tabsData.set", tabsData });
	await cdp.Page.navigate({ url: url + "?auto" }, tab);
	await verifyDownload(false, tab);
	await cdp.Page.navigate({ url: url + "?missing" }, tab);
	await until(() => evaluate(tab, "location.search=='?missing' && document.readyState=='complete'"), "second page");
	await verifyMismatch();
	console.log("PASS automatic saving via the MV3 worker and offscreen document");
	assert.equal(await submit("footer", secondUrl, "Other"), await run("chrome.i18n.getMessage('siteRuleSaved')"));
	await cdp.Page.navigate({ url: secondUrl }, tab);
	const other = await until(async () => (await files()).find(name => !seen.has(name)), "second website");
	assert.match(other, /^Other\//);
	const content = await readFile(join(downloads, other), "utf8");
	assert.match(content, /Unrelated footer/);
	assert.ok(!content.includes("data-sf-center"));
	assert.doesNotMatch(content, /Keep title|Keep text|Nested match|Outside article/);
	seen.add(other);
	console.log("PASS independent rules on two hosts", other);
	await testLinuxDo({ worker, click, readPicker, run, message, openPage, submit, files, seen, downloads, until, evaluate });
} catch (error) {
	console.error(stderr);
	throw error;
} finally {
	server.close();
	if (child.exitCode === null && !child.signalCode) {
		child.kill();
		await once(child, "exit");
	}
	await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
