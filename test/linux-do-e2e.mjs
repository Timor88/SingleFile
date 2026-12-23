/* eslint-disable no-console */
/* global Buffer */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { cdp } from "simple-cdp";

export async function testLinuxDo({ worker, click, readPicker, run, message, openPage, submit, files, seen, downloads, until, evaluate }) {
	const topic = "https://linux.do/t/topic/123/8";
	const numbers = Array.from({ length: 45 }, (_, i) => i + 1);
	const requests = [];
	let denyTopic = true, fail = false, missingImage = false;
	const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yLZ8AAAAASUVORK5CYII=";
	function post(n) {
		return {
			topic_id: 123, id: n + 500, post_number: n, username: "Author-" + n,
			avatar_template: n == 32 ? "/avatar/{size}.png" : undefined,
			created_at: "2026-01-01T12:34:56Z", reply_to_post_number: n > 1 ? n - 1 : null,
			cooked: (n == 33 ? "<img srcset=\"/pic.png 2x\">" : "") + "<p class=\"post-text\">Body-" + n + "!</p>" + (n == 32 ? "<img data-src=\"/pic.png\" onerror=\"BAD_EVENT()\" alt=\"Offline\"><script>BAD_SCRIPT()</script><a href=\"javascript:BAD_LINK()\">Link</a>" : "")
		};
	}
	const initial = { id: 123, title: "Topic fixture", posts_count: numbers.length, post_stream: { stream: numbers.map(n => n + 500), posts: [post(1), post(2)] } };
	// Intercept only the fake forum. DNS for linux.do is also disabled in this profile.
	cdp.Fetch.addEventListener("requestPaused", async event => {
		const { requestId, request } = event.params;
		const url = new globalThis.URL(request.url);
		if (globalThis.process.env.SF_E2E_DEBUG) { console.log(url.pathname); }
		let body, type = "application/json";
		if (url.pathname == "/t/123.json") {
			if (denyTopic) {
				return cdp.Fetch.fulfillRequest({ requestId, responseCode: 403 }, event.sessionId);
			}
			body = JSON.stringify(initial);
		} else if (url.pathname == "/t/123/posts.json") {
			const ids = url.searchParams.getAll("post_ids[]").map(Number);
			requests.push(ids);
			const posts = ids.map(id => post(id - 500)).reverse();
			if (fail) {
				posts.pop();
			}
			body = JSON.stringify({ post_stream: { posts } });
		} else if (url.pathname == "/pic.png" && missingImage) {
			return cdp.Fetch.failRequest({ requestId, errorReason: "Failed" }, event.sessionId);
		} else if (url.pathname == "/pic.png" || url.pathname == "/avatar/90.png") {
			type = "image/png";
			body = Buffer.from(png, "base64");
		} else {
			type = "text/html; charset=UTF-8";
			body = `<!doctype html><html class="desktop-view" data-theme="night"><head><title>Linux DO</title><script type="application/json" id="data-preloaded">${JSON.stringify({ extra: "UNSAVED_FLOOR", topic_123: JSON.stringify(initial) })}</script>
				<style>:root{--primary:rgb(216, 222, 235)} body.category{background:rgb(27,33,44)}
				.desktop-view .posts-wrapper .post-stream .boxed .post__row .topic-body .contents .cooked{font-size:19px;color:var(--primary);line-height:29px}
				.cooked .hljs-keyword{color:rgb(162, 203, 225)} .topic-avatar{width:53px}</style></head>
				<body class="category"><nav>Outside</nav><div id="main-outlet"><div id="topic-title"><h1>Original title</h1></div>
				<section id="topic"><div class="posts-wrapper"><div class="post-stream">
				<div class="topic-post" data-post-number="1"><article id="post_1" class="boxed" data-post-id="501">
				<div class="post__row row"><div class="topic-avatar"></div><div class="topic-body post__body">
				<div class="topic-meta-data">Author-1</div><div class="contents"><div class="cooked"><p>Body-1!</p><img alt="Responsive" srcset="data:image/png;base64,${png} 2x">
				<pre><code><span class="hljs-keyword">Original highlight</span></code></pre></div></div></div></div></article></div>
				<div class="post-stream--cloaked" id="post_2" style="height:400px">Placeholder</div>
				<div class="topic-post" data-post-number="41"><article id="post_41"><div class="cooked">Body-41!</div></article></div>
				</div></div></section></div></body></html>`;
		}
		await cdp.Fetch.fulfillRequest({ requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: type }, { name: "Cache-Control", value: "no-store" }], body: Buffer.from(body).toString("base64") }, event.sessionId);
	});
	await cdp.Fetch.enable({ patterns: [{ urlPattern: "https://linux.do/*" }] });
	assert.equal(await submit("#main-outlet", topic, "Topics", true, 7), await run("chrome.i18n.getMessage('siteRuleSaved')"));
	const getRule = async () => (await message({ method: "config.getSiteRules" })).find(rule => rule.hostname == "linux.do");
	const rule = await getRule();
	assert.equal(rule.linuxDoMaxFloor, 7);
	assert.equal(rule.linuxDo, true);
	console.log("PASS Linux DO switch stored in options");
	const tab = await openPage(topic);
	const inspect = (session, selector) => evaluate(session, `(() => {
		const el = document.querySelector(${JSON.stringify(selector)});
		if (!el) return null;
		const css = getComputedStyle(el);
		return [css.color, css.fontSize, css.lineHeight, getComputedStyle(document.body).backgroundColor, document.documentElement.dataset.theme];
	})()`);
	const original = await inspect(tab, "#post_1 .cooked");
	assert.equal(original[1], "19px");
	const tabId = await run("chrome.tabs.query({}).then(t=>t.find(x=>x.url==" + JSON.stringify(topic) + ").id)");
	const scripts = ["lib/single-file.js", "lib/single-file-extension.js"];
	await run("chrome.scripting.executeScript(" + JSON.stringify({ target: { tabId }, files: scripts }) + ").then(()=>true)");
	const options = { ...await message({ method: "tabs.getOptions", url: topic }), tabId };
	const save = () => run("chrome.tabs.sendMessage(" + tabId + "," + JSON.stringify({ method: "content.save", options }) + ")");
	async function verify(limit) {
		const file = await until(async () => {
			const error = await evaluate(tab, "(()=>{const b=document.querySelector('singlefile-error-bar');return (b?.shadowRoot||b)?.textContent.slice(-250)})()");
			if (error) {
				throw new Error(error);
			}
			return (await files()).find(name => !seen.has(name));
		}, "Linux DO archive");
		seen.add(file);
		assert.match(file, /^Topics\//);
		const html = await readFile(join(downloads, file), "utf8");
		assert.deepEqual(Array.from(html.matchAll(/Body-(\d+)!/g), match => Number(match[1])), numbers.slice(0, limit));
		assert.match(html, /Original highlight/);
		assert.ok(!html.includes(await run("chrome.i18n.getMessage('linuxDoImages')")));
		assert.match(html, /Original title/);
		assert.doesNotMatch(html, /max-width:840px|Placeholder|post-stream--cloaked|BAD_|Outside|UNSAVED_FLOOR/);
		const offline = await openPage(pathToFileURL(join(downloads, file)).href);
		await cdp.Page.bringToFront({}, tab);
		assert.deepEqual(await inspect(offline, "#post_1 .cooked"), original);
		assert.deepEqual(await inspect(offline, "#post_2 .cooked .post-text"), original);
		assert.equal(await evaluate(offline, "document.querySelector('#post_2 .topic-avatar').offsetWidth"), 53);
		assert.equal((await inspect(offline, ".hljs-keyword"))[0], "rgb(162, 203, 225)");
		assert.equal(await evaluate(offline, "document.querySelectorAll('.post-stream .topic-post').length"), limit || 45);
		console.log("PASS original theme, title, highlighted code and computed styles on first post and restored replies");
		if (limit) {
			assert.ok(html.includes(await run("chrome.i18n.getMessage('linuxDoMaxFloor')") + " #" + limit));
			assert.deepEqual(requests.splice(0).flat(), numbers.slice(2, limit).map(n => n + 500));
			assert.equal(await evaluate(offline, "document.querySelector('#post_1 img[alt=Responsive]').naturalWidth > 0"), true);
			console.log("PASS saved through floor", limit, "with bounded requests");
			return;
		}
		assert.match(html, /Author-45/);
		assert.match(html, /2026-01-01T12:34:56/);
		assert.match(html, /data:image\/png;base64,/);
		assert.equal(await evaluate(offline, "document.querySelector('#post_32 .cooked img').naturalWidth"), 1);
		assert.equal(await evaluate(offline, "document.querySelector('#post_32 .topic-avatar img.avatar').naturalWidth"), 1);
		assert.equal(await evaluate(offline, "document.querySelector('#post_33 .cooked img').naturalWidth"), 1);
		assert.deepEqual(requests.splice(0).map(batch => batch.length), [20, 20, 3]);
		console.log("PASS first post, 44 ordered replies, metadata, offline image, unsafe markup removed", file);
	}
	await save();
	await verify(7);
	denyTopic = false;
	console.log("PASS manual topic 403 recovery using preloaded data");
	await run("chrome.tabs.sendMessage(" + tabId + ", {method:'content.sitePicker'})");
	const picker = (selector, op = "value") => run("chrome.scripting.executeScript({target:{tabId:" + tabId + "},func:" + readPicker.toString() + ",args:" + JSON.stringify([selector, op]) + "}).then(r=>r[0].result)");
	assert.equal(await picker("input[type=number]"), "7");
	await picker("input[type=number]", "clear");
	await click(tab, await picker(".primary", "center"));
	await until(async () => (await getRule()).linuxDoMaxFloor === undefined, "clearing limit in picker");
	delete rule.linuxDoMaxFloor;
	console.log("PASS picker restores the limit and clearing restores unlimited mode");
	await evaluate(tab, "new MutationObserver(()=>{if(Array.from(document.querySelectorAll('singlefile-rule-notice')).some(el=>el.textContent.includes('/45')))window.progressSeen=true}).observe(document.documentElement,{subtree:true,childList:true})");
	await save();
	if (await evaluate(tab, "!!document.querySelector('singlefile-error-bar')")) {
		throw new Error(await evaluate(tab, "(()=>{const b=document.querySelector('singlefile-error-bar');return (b.shadowRoot||b).textContent.slice(-500)})()"));
	}
	await verify();
	assert.equal(await evaluate(tab, "window.progressSeen"), true);
	assert.equal(await evaluate(tab, "document.querySelector('#post_2').textContent"), "Placeholder");
	fail = true;
	await save();
	const warning = await run("chrome.i18n.getMessage('linuxDoIncomplete')");
	await until(() => evaluate(tab, "(()=>{const b=document.querySelector('singlefile-error-bar');return (b?.shadowRoot||b)?.textContent.includes(" + JSON.stringify(warning) + ")})()"), "incomplete topic warning");
	assert.equal((await files()).length, seen.size);
	console.log("PASS progress, live DOM unchanged, missing reply stops download with warning");
	requests.length = 0;
	fail = false;
	const change = selector => message({ method: "config.changeSiteRule", previous: rule.hostname, rule: { ...rule, selector } });
	await change("#post_1");
	await save();
	const selectionWarning = await run("chrome.i18n.getMessage('linuxDoSelector')");
	await until(() => evaluate(tab, "(()=>{const b=document.querySelector('singlefile-error-bar');return (b?.shadowRoot||b)?.textContent.includes(" + JSON.stringify(selectionWarning) + ")})()"), "whitelist would omit replies");
	assert.equal((await files()).length, seen.size);
	await change(rule.selector);
	requests.length = 0;
	console.log("PASS first-post-only selector rejected in full topic mode");
	const { targetInfos } = await cdp.Target.getTargets();
	const offscreen = targetInfos.find(target => target.url.endsWith("/src/ui/pages/offscreen-document.html"));
	for (const targetId of [worker.id, offscreen.targetId]) {
		const { sessionId } = await cdp.Target.attachToTarget({ targetId, flatten: true });
		await cdp.Fetch.enable({ patterns: [{ urlPattern: "https://linux.do/*" }] }, sessionId);
	}
	const tabsData = await message({ method: "tabsData.get" });
	tabsData[tabId] = { autoSave: true };
	await message({ method: "tabsData.set", tabsData });
	await cdp.Page.navigate({ url: topic + "?auto" }, tab);
	await until(() => evaluate(tab, "location.search=='?auto' && document.readyState=='complete'"), "Linux DO auto");
	await verify();
	console.log("PASS automatic Linux DO capture");
	const editLimit = async value => {
		await run("(() => { const row = Array.from(document.querySelectorAll('#siteRules .site-list > div')).find(row=>row.querySelector('strong').textContent=='linux.do'); row.querySelector('button').click(); const f=document.querySelector('#siteRules form'); if(f.elements.linuxDoMaxFloor.disabled)throw new Error('Limit hidden'); f.elements.linuxDoMaxFloor.value=" + JSON.stringify(value) + "; f.requestSubmit(); })()");
		await until(async () => (await getRule()).linuxDoMaxFloor === (value || undefined), "editing limit");
	};
	await editLimit(24);
	denyTopic = true;
	await cdp.Page.navigate({ url: topic + "?limited" }, tab);
	await verify(24);
	denyTopic = false;
	console.log("PASS automatic topic 403 recovery using preloaded data");
	await editLimit("");
	missingImage = true;
	await cdp.Page.navigate({ url: topic + "?image" }, tab);
	const partial = await until(async () => (await files()).find(name => !seen.has(name)), "topic with unavailable image");
	const html = await readFile(join(downloads, partial), "utf8");
	const imageWarning = await run("chrome.i18n.getMessage('linuxDoImages')");
	assert.ok(html.includes(imageWarning));
	assert.match(html, /Body-45!/);
	console.log("PASS unavailable image warning saved with intact text");
}
