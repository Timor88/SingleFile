/* global URL */
import test from "node:test";
import assert from "node:assert/strict";
import { checkLinuxDoDocument } from "../src/core/common/linux-do-document.js";
import { normalizeSiteRule } from "../src/core/common/site-rules.js";
import { linuxDoTopicId, loadLinuxDoTopic, readLinuxDoPreload } from "../src/core/common/linux-do.js";

const rule = { hostname: "linux.do", linuxDo: true };
const topicUrl = "https://linux.do/t/topic/123/9?u=reader";
const post = n => ({ id: n + 200, topic_id: 123, post_number: n, username: "author", cooked: "<p>Post " + n + "</p>" });
const response = body => ({ ok: true, json: async () => body });
const topic = { id: 123, title: "Test", posts_count: 3, post_stream: { stream: [201, 202, 204], posts: [post(1)] } };

test("Linux DO is opt-in, restricted to real topic pages and never overrides a manual selection", () => {
	assert.equal(normalizeSiteRule(rule).linuxDo, true);
	assert.equal(normalizeSiteRule({ ...rule, hostname: "example.com", directory: "pages" }).linuxDo, undefined);
	for (const path of ["/t/123", "/t/123/9", "/t/topic/123/9", "/t/test-slug/123", "/t/中文/123/"]) {
		assert.equal(linuxDoTopicId("https://linux.do" + path, rule, {}), 123);
	}
	for (const url of ["https://linux.do.evil/t/topic/123", "https://linux.do/t/topic/123/print", "https://linux.do/latest", "http://linux.do/t/123", "https://linux.do:8080/t/123"]) {
		assert.equal(linuxDoTopicId(url, rule, {}), undefined);
	}
	for (const options of [{ selected: true }, { frameId: 4 }]) {
		assert.equal(linuxDoTopicId(topicUrl, rule, options), undefined);
	}
	assert.equal(linuxDoTopicId(topicUrl, {}, {}), undefined);
});

test("fetches only missing IDs in bounded batches and restores stream order, including gaps", async () => {
	const ids = Array.from({ length: 48 }, (_, index) => index + 201);
	ids[47] = 250;
	const requests = [], progress = [];
	const result = await loadLinuxDoTopic(123, (done, count) => progress.push([done, count]), async (input, init) => {
		const url = new URL(input);
		assert.equal(init.credentials, "include");
		assert.equal(init.redirect, "error");
		assert.equal(url.origin, "https://linux.do");
		if (url.pathname == "/t/123.json") {
			return response({ ...topic, posts_count: 48, post_stream: { posts: [post(1)], stream: ids } });
		}
		assert.equal(url.pathname, "/t/123/posts.json");
		const batch = url.searchParams.getAll("post_ids[]").map(Number);
		assert.ok(batch.length <= 20);
		requests.push(...batch);
		return response({ post_stream: { posts: batch.reverse().map(id => post(id - 200)) } });
	});
	assert.deepEqual(requests, ids.slice(1));
	assert.deepEqual(result.posts.map(item => item.id), ids);
	assert.deepEqual(progress.at(-1), [48, 48]);
});

test("missing, wrong-topic or empty posts and access failures stop the archive", async () => {
	for (const item of [null, { ...post(2), topic_id: 999 }, { ...post(2), cooked: "" }, { ...post(2), hidden: true }]) {
		const fetcher = async url => response(String(url).includes("/posts.json") ? { post_stream: { posts: [post(4), item].filter(Boolean) } } : topic);
		await assert.rejects(loadLinuxDoTopic(123, () => {}, fetcher), /linuxDoIncomplete/);
	}
	for (const status of [403, 429, 503]) {
		await assert.rejects(loadLinuxDoTopic(123, () => {}, async () => ({ ok: false, status })), new RegExp(String(status)));
	}
	await assert.rejects(loadLinuxDoTopic(123, () => {}, async () => response({ ...topic, posts_count: 4 })), /linuxDoIncomplete/);
});

test("the optional last floor is stored only for enabled Linux DO rules", () => {
	const limit = linuxDoMaxFloor => normalizeSiteRule({ ...rule, linuxDoMaxFloor }).linuxDoMaxFloor;
	assert.equal(limit("20"), 20);
	assert.equal(limit(""), undefined);
	assert.equal(limit(undefined), undefined);
	for (const value of [0, -1, 1.2, "no", true, Number.MAX_SAFE_INTEGER + 1]) {
		assert.throws(() => limit(value), /linuxDoInvalidFloor/);
	}
	assert.equal(normalizeSiteRule({ ...rule, linuxDo: false, directory: "Archive", linuxDoMaxFloor: 3 }).linuxDoMaxFloor, undefined);
});

test("the first floor alone needs no extra request even when more posts are preloaded", async () => {
	const initial = { ...topic, post_stream: { ...topic.post_stream, posts: [post(1), post(2)] } };
	const calls = [];
	const result = await loadLinuxDoTopic(123, () => {}, async url => {
		calls.push(url);
		return response(initial);
	}, { maxFloor: 1 });
	assert.equal(calls.length, 1);
	assert.deepEqual(result.posts.map(p => p.post_number), [1]);
});

test("limits are inclusive floor numbers, not counts, and gaps do not pull in later posts", async () => {
	const calls = [], progress = [];
	const initial = { ...topic, post_stream: { ...topic.post_stream, posts: [post(1), post(4)] } };
	const result = await loadLinuxDoTopic(123, (done, total) => progress.push([done, total]), async url => {
		if (url.includes("/posts.json")) {
			calls.push(...new URL(url).searchParams.getAll("post_ids[]"));
			return response({ post_stream: { posts: [post(2)] } });
		}
		return response(initial);
	}, { maxFloor: 3 });
	assert.deepEqual(calls, ["202"]);
	assert.deepEqual(result.posts.map(p => p.post_number), [1, 2]);
	assert.deepEqual(progress.at(-1), [2, 2]);
});

test("an unavailable post in the requested range still blocks the archive", async () => {
	const request = async url => response(url.includes("/posts.json") ? { post_stream: { posts: [] } } : topic);
	await assert.rejects(loadLinuxDoTopic(123, () => {}, request, { maxFloor: 2 }), /linuxDoIncomplete/);
});

test("Linux DO counts each embedded image once, including srcset-only images", () => {
	const png = "data:image/png;base64,iVBORw0KGgo=";
	const image = attrs => ({ getAttribute: key => attrs[key] ?? null });
	const images = Array.from({ length: 56 }, () => image({ src: png }));
	images.push(image({ srcset: png + " 2x" }), image({ srcset: png + " 360w, " + png + " 720w" }),
		image({ src: "data:,", srcset: png + " 1x" }), image({ srcset: png + " 2x" }));
	const notices = [];
	const doc = {
		querySelectorAll: selector => selector.endsWith(" img") ? images : [{ dataset: { sfLinuxDoFloor: "1" }, textContent: "Post" }],
		createElement: () => ({ style: {} }),
		body: { prepend: element => notices.push(element.textContent) }
	};
	const options = { linuxDoExpected: { floors: [1], images: 60, warning: "partial" } };
	checkLinuxDoDocument(doc, options);
	assert.deepEqual(notices, []);
	images[59] = image({ src: "data:,", srcset: "https://linux.do/missing.png 2x" });
	checkLinuxDoDocument(doc, options);
	assert.deepEqual(notices, ["partial · 59/60"]);
});

test("a 403 on topic JSON can use a matching page snapshot and still request missing replies", async () => {
	const urls = [];
	const result = await loadLinuxDoTopic(123, () => {}, async url => {
		urls.push(url);
		if (!url.includes("posts.json")) {
			return { ok: false, status: 403 };
		}
		return response({ post_stream: { posts: [post(2)] } });
	}, { preloaded: topic, maxFloor: 2 });
	assert.deepEqual(result.posts.map(p => p.post_number), [1, 2]);
	assert.deepEqual(urls.map(url => new URL(url).pathname), ["/t/123.json", "/t/123/posts.json"]);
});

test("403 cannot reuse other topics, incomplete indexes or hide a denied reply batch", async () => {
	const denied = async () => ({ ok: false, status: 403 });
	for (const preloaded of [undefined, { ...topic, id: 99 }, { ...topic, posts_count: 9 }, { ...topic, posts_count: undefined }]) {
		await assert.rejects(loadLinuxDoTopic(123, () => {}, denied, { preloaded }), /403.*\/t\/123\.json/);
	}
	await assert.rejects(loadLinuxDoTopic(123, () => {}, denied, { preloaded: topic }), /403.*\/t\/123\/posts\.json.*1\/3/);
	for (const status of [401, 429]) {
		await assert.rejects(loadLinuxDoTopic(123, () => {}, async () => ({ ok: false, status }), { preloaded: topic, maxFloor: 1 }), new RegExp(String(status)));
	}
});

test("page preload rejects stale indexes, malformed JSON and unrelated page data", () => {
	const element = { dataset: { preloaded: JSON.stringify({ account: "private", topic_123: topic }) } };
	const visible = [{ dataset: { postId: "201" } }];
	const doc = { location: { href: topicUrl }, getElementById: () => element, querySelectorAll: () => visible };
	const snapshot = readLinuxDoPreload(doc);
	assert.equal(snapshot.id, topic.id);
	assert.equal(snapshot.account, undefined);
	visible.push({ dataset: { postId: "205" } });
	assert.equal(readLinuxDoPreload(doc), undefined);
	visible.pop();
	element.dataset.preloaded = "{";
	assert.equal(readLinuxDoPreload(doc), undefined);
	element.dataset.preloaded = JSON.stringify({ topic_123: { ...topic, id: 456 } });
	assert.equal(readLinuxDoPreload(doc), undefined);
});
