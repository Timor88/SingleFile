/* global URL, AbortSignal, setTimeout */

const ORIGIN = "https://linux.do";
const BATCH_SIZE = 20;

export function linuxDoTopicId(url, rule, options) {
	if (!rule?.linuxDo || rule.hostname != "linux.do" || options.selected || options.frameId) {
		return;
	}
	return topicIdFromURL(url);
}

function topicIdFromURL(url) {
	const { origin, pathname } = new URL(url);
	const match = /^\/t\/(?:[^/]*[^/0-9][^/]*\/)?(\d+)(?:\/\d+)?\/?$/.exec(pathname);
	if (origin == ORIGIN && match && isId(Number(match[1]))) {
		return Number(match[1]);
	}
}

function isId(value) {
	return Number.isSafeInteger(value) && value > 0;
}

// Only copy the current topic, never the full Discourse bootstrap (account,
// preferences, etc.). A single-page navigation can leave a different topic here.
export function readLinuxDoPreload(doc) {
	const id = topicIdFromURL(doc.location.href);
	const element = id && doc.getElementById("data-preloaded");
	if (!element) {
		return;
	}
	try {
		const payload = JSON.parse(element.dataset.preloaded || element.getAttribute("content") || element.textContent);
		const value = payload["topic_" + id];
		const topic = typeof value == "string" ? JSON.parse(value) : value;
		if (topic?.id === id && Array.isArray(topic.post_stream?.posts) && Array.isArray(topic.post_stream.stream)) {
			const { title, posts_count, post_stream: { stream, posts } } = topic;
			// The index may predate replies that appeared while the tab was open.
			const ids = new Set(stream);
			for (const article of doc.querySelectorAll("#topic .post-stream > .topic-post > article[data-post-id]")) {
				if (!ids.has(Number(article.dataset.postId))) {
					return;
				}
			}
			return { id, title, posts_count, post_stream: { stream, posts: posts.map(copyPost) } };
		}
	} catch {
		// Absence of usable page data must not prevent the normal request.
	}
}

function copyPost({ id, topic_id, post_number, username, name, user_id, avatar_template, created_at, cooked, reply_to_post_number, hidden, deleted_at }) {
	return { id, topic_id, post_number, username, name, user_id, avatar_template, created_at, cooked, reply_to_post_number, hidden, deleted_at };
}

export async function loadLinuxDoTopic(topicId, progress, request = globalThis.fetch, { signal, maxFloor, preloaded } = {}) {
	const label = key => globalThis.browser?.i18n?.getMessage(key) || key;
	const incomplete = detail => new Error(label("linuxDoIncomplete") + (detail ? " · " + detail : ""));
	async function get(url, batchProgress) {
		let result;
		try {
			const timeout = AbortSignal.timeout(25000);
			result = await request(url, {
				credentials: "include", redirect: "error", cache: "no-store",
				signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
				headers: { Accept: "application/json" }
			});
			if (result.ok) {
				return await result.json();
			}
		} catch {
			signal?.throwIfAborted();
			throw incomplete(label("linuxDoAccess"));
		}
		signal?.throwIfAborted();
		if (result.status == 403 && url === root + ".json" && preloaded?.id === topicId &&
			isId(preloaded.posts_count) && preloaded.post_stream?.stream?.length === preloaded.posts_count &&
			Array.isArray(preloaded.post_stream.posts)) {
			return preloaded;
		}
		const path = new URL(url).pathname;
		throw incomplete(["HTTP " + result.status, path, batchProgress, label("linuxDoAccess")].filter(Boolean).join(" · "));
	}

	if (!isId(topicId) || (maxFloor !== undefined && !isId(maxFloor))) {
		throw incomplete();
	}
	const root = ORIGIN + "/t/" + topicId;
	progress(0, 0);
	const topic = await get(root + ".json");
	const stream = topic?.post_stream?.stream;
	if (topic?.id !== topicId || !Array.isArray(stream) || !stream.length || !stream.every(isId) ||
		new Set(stream).size !== stream.length || (!maxFloor && topic.posts_count > stream.length)) {
		throw incomplete(label("linuxDoAccess"));
	}
	// The stream contains post IDs, not floor numbers. A gap in the numbering
	// reduces how many IDs can still fall within the requested range.
	const ids = stream.slice(0, maxFloor);
	const positions = new Map(ids.map((id, index) => [id, index]));
	const posts = new Map();
	let reachedLimit = false;
	function collect(items) {
		if (!Array.isArray(items)) {
			throw incomplete();
		}
		for (const post of items) {
			if (!post || post.topic_id !== topicId || !isId(post.post_number) || !positions.has(post.id)) {
				continue;
			}
			if (maxFloor) {
				const index = positions.get(post.id);
				const remaining = Math.max(0, maxFloor - post.post_number + 1);
				ids.length = Math.min(ids.length, index + remaining);
				reachedLimit ||= post.post_number >= maxFloor;
			}
			if (!post.hidden && !post.deleted_at && typeof post.cooked == "string" && post.cooked.trim()) {
				posts.set(post.id, copyPost(post));
			}
		}
	}

	collect(topic.post_stream.posts);
	const missing = ids.filter(id => !posts.has(id));
	let loaded = ids.length - missing.length;
	progress(loaded, ids.length);
	for (let index = 0; index < missing.length && loaded < ids.length; index += BATCH_SIZE) {
		if (index) {
			await new Promise(resolve => setTimeout(resolve, 350));
		}
		signal?.throwIfAborted();
		const batch = missing.slice(index, index + BATCH_SIZE).filter(id => positions.get(id) < ids.length);
		const url = new URL(root + "/posts.json");
		batch.forEach(id => url.searchParams.append("post_ids[]", id));
		const result = await get(url.href, loaded + "/" + ids.length);
		const previousCount = ids.length;
		collect(result?.post_stream?.posts);
		const required = batch.filter(id => positions.get(id) < ids.length);
		const received = required.filter(id => posts.has(id)).length;
		loaded = previousCount == ids.length ? loaded + received : ids.filter(id => posts.has(id)).length;
		progress(loaded, ids.length);
		if (received != required.length) {
			throw incomplete(loaded + "/" + ids.length);
		}
	}
	const ordered = ids.map(id => posts.get(id));
	if (ordered[0]?.post_number !== 1 || (!reachedLimit && topic.posts_count > stream.length) ||
		ordered.some((post, i) => !post || (maxFloor && post.post_number > maxFloor) || (i && post.post_number <= ordered[i - 1].post_number))) {
		throw incomplete();
	}
	return { id: topicId, title: topic.title, posts: ordered, maxFloor };
}
