/* global URL */

import { process as parseSrcset } from "single-file-core/vendor/html-srcset-parser.js";

// Cooked HTML is forum content, never extension UI. Parse it in an inert
// template and copy only formatting, links and images into a detached document.
const FORMAT = new Set("a abbr aside b blockquote br caption code dd del details div dl dt em figcaption figure h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p pre q s small span strong sub summary sup table tbody td th thead tr u ul".split(" "));
const DROP = new Set("script style iframe object embed template svg math form button textarea audio video".split(" "));

export function prepareLinuxDoDocument(options, topic, label) {
	// The API supplies the post stream. Keep SingleFile's capture of the current
	// document, including its theme, stylesheet indexes, images and font data.
	options.saveRawPage = false;
	options.saveScrollPosition = false;
	options.removeFrames = true;
	options.blockScripts = true;
	options.removeUnusedGlyphs = false;
	options.linuxDoPrepare = (doc, capture) => populateStream(doc, capture, topic, label);
}

function populateStream(doc, options, topic, label) {
	const outlet = doc.querySelector("#main-outlet");
	const stream = outlet?.querySelector("#topic .post-stream") || outlet?.querySelector(".post-stream");
	if (!stream) {
		throw new Error(label("linuxDoNotReady"));
	}
	// Discourse's bootstrap JSON can include the text of excluded floors.
	doc.querySelectorAll("#data-preloaded").forEach(element => element.remove());
	const base = "https://linux.do/t/topic/" + topic.id;
	const create = (parent, tag, className, text) => {
		const element = doc.createElement(tag);
		if (className) {
			element.className = className;
		}
		if (text) {
			element.textContent = text;
		}
		parent.append(element);
		return element;
	};
	// Reuse rendered posts, retaining native markup such as highlighted code,
	// lightboxes, avatar flair and the topic map. Ignore virtual placeholders.
	const rendered = new Map();
	for (const section of stream.children) {
		if (!section.matches(".topic-post:not(.post-stream--cloaked)")) {
			continue;
		}
		const article = section.querySelector("article[id^=post_]");
		const body = article?.querySelector(".cooked");
		if (body && (body.textContent.trim() || body.querySelector("img"))) {
			rendered.set(article.id, { section, article, body });
		}
	}
	const fragment = doc.createDocumentFragment();
	const bodies = [];
	for (const post of topic.posts) {
		const existing = rendered.get("post_" + post.post_number);
		let section, body;
		if (existing && (!existing.article.dataset.postId || Number(existing.article.dataset.postId) === post.id)) {
			({ section, body } = existing);
			// Expanded inline replies would duplicate floors, including ones beyond the limit.
			section.querySelectorAll(".embedded-posts").forEach(element => element.remove());
		} else {
			({ section, body } = buildPost(post));
		}
		if (!body.textContent.trim() && !body.querySelector("img")) {
			throw new Error(label("linuxDoIncomplete") + " · #" + post.post_number);
		}
		body.dataset.sfLinuxDoFloor = post.post_number;
		bodies.push(body);
		fragment.append(section);
	}
	stream.replaceChildren(fragment);
	if (topic.maxFloor) {
		const range = doc.createElement("small");
		range.textContent = label("linuxDoMaxFloor") + " #" + topic.maxFloor + " · " + bodies.length + " " + label("linuxDoPosts");
		stream.before(range);
	}
	// A narrower whitelist must never silently truncate a complete topic.
	if (options.selectedElementsSelector) {
		const matches = new Set(doc.body.querySelectorAll(options.selectedElementsSelector));
		if (!matches.size) {
			throw new Error(label("siteNoMatch") + " " + options.selectedElementsSelector);
		}
		if (!bodies.every(body => {
			for (let node = body; node; node = node.parentElement) {
				if (matches.has(node)) {
					return true;
				}
			}
		})) {
			throw new Error(label("linuxDoSelector"));
		}
	}
	options.linuxDoExpected = {
		floors: topic.posts.map(post => post.post_number),
		images: bodies.reduce((count, body) => count + body.querySelectorAll("img").length, 0),
		warning: label("linuxDoImages")
	};

	function buildPost(post) {
		const number = post.post_number;
		const section = doc.createElement("div");
		section.className = "topic-post clearfix post--regular regular post--sticky-avatar sticky-avatar";
		if (number == 1 || (post.user_id && post.user_id == topic.posts[0].user_id)) {
			section.classList.add("post--topic-owner", "topic-owner");
		}
		section.dataset.postNumber = number;
		const article = create(section, "article", "boxed onscreen-post");
		article.id = "post_" + number;
		article.dataset.postId = post.id;
		if (post.user_id) {
			article.dataset.userId = post.user_id;
		}
		const row = create(article, "div", "post__row row");
		const avatar = create(create(row, "div", "topic-avatar"), "div", "post-avatar");
		const userURL = "https://linux.do/u/" + encodeURIComponent(post.username || "");
		if (typeof post.avatar_template == "string" && post.avatar_template) {
			const src = post.avatar_template.replace("{size}", "90");
			if (URL.canParse(src, base) && new URL(src, base).protocol == "https:") {
				const link = create(avatar, "a", "main-avatar");
				link.href = userURL;
				const image = create(link, "img", "avatar");
				image.src = new URL(src, base).href;
				image.width = image.height = 45;
				image.alt = post.username || "";
			}
		}
		const wrapper = create(row, "div", "post__body topic-body clearfix");
		const meta = create(wrapper, "div", "topic-meta-data");
		const names = create(meta, "div", "names trigger-user-card");
		const fullName = post.name && post.name != post.username;
		if (fullName) {
			create(create(names, "span", "first full-name"), "a", "", post.name).href = userURL;
		}
		create(create(names, "span", fullName ? "second username" : "first username"), "a", "", post.username).href = userURL;
		const infos = create(meta, "div", "post-infos");
		if (post.reply_to_post_number) {
			create(infos, "a", "post-info reply-to-tab", "↩ #" + post.reply_to_post_number).href = "#post_" + post.reply_to_post_number;
		}
		const date = new Date(post.created_at);
		if (Number.isFinite(date.getTime())) {
			const link = create(create(infos, "div", "post-info post-date"), "a", "post-date");
			link.href = base + "/" + number;
			create(link, "time", "relative-date", date.toLocaleString()).dateTime = date.toISOString();
		}
		create(infos, "a", "post-info linuxfloor", "#" + number).href = base + "/" + number;
		const contents = create(wrapper, "div", "post__regular regular post__contents contents");
		const body = create(contents, "div", "cooked");
		const template = doc.createElement("template");
		template.innerHTML = post.cooked;
		copyContent(template.content, body);
		return { section, body };
	}

	function copyContent(source, target) {
		for (const node of source.childNodes) {
			if (node.nodeType == 3) {
				target.append(node.data);
			} else if (node.nodeType == 1 && !DROP.has(node.localName)) {
				const tag = node.localName;
				if (!FORMAT.has(tag)) {
					copyContent(node, target);
					continue;
				}
				const element = create(target, tag);
				for (const name of ["alt", "title", "colspan", "rowspan", "start", "open", "dir", "class", "lang", "width", "height"]) {
					if (node.hasAttribute(name)) {
						element.setAttribute(name, node.getAttribute(name));
					}
				}
				if (tag == "img" || tag == "a") {
					const attr = tag == "img" ? "src" : "href";
					const raw = tag == "img" ? getPostImageSource(node) : node.getAttribute(attr);
					if (tag == "img" && /^data:image\/(?:gif|png|webp|jpeg|avif);base64,/i.test(raw)) {
						element.setAttribute("src", raw);
					} else if (raw && URL.canParse(raw, base)) {
						const url = new URL(raw, base);
						if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) {
							element.setAttribute(attr, url.href);
						}
					}
				}
				copyContent(node, element);
			}
		}
	}
}

// Discourse may supply only density/width candidates. Data URLs contain
// commas, so use the same srcset parser as SingleFile.
function candidates(element) {
	const value = element.getAttribute("srcset");
	return value ? parseSrcset(value).filter(candidate => !candidate.descriptors) : [];
}

function getPostImageSource(image) {
	const src = image.dataset.src || image.dataset.original || image.getAttribute("src");
	if (src && src != "data:,") {
		return src;
	}
	return candidates(image).find(({ url }) => /^(?:https?:|\/|data:image\/)/i.test(url))?.url;
}

function hasOfflineImage(image, compressed) {
	const embedded = url => url && (/^data:(?:image\/[^,;]+|application\/octet-stream)(?:;[^,]*)?,./i.test(url) ||
		(compressed && /^(?:\.\/)?images\//.test(url)));
	const hasCandidate = element => candidates(element).some(({ url }) => embedded(url));
	if (embedded(image.getAttribute("src")) || hasCandidate(image)) {
		return true;
	}
	const picture = image.parentElement;
	return picture?.localName == "picture" && Array.from(picture.querySelectorAll(":scope > source[srcset]")).some(hasCandidate);
}

// Check the final document after allowlist filtering and resource embedding.
export function checkLinuxDoDocument(doc, options) {
	const { floors, images, warning } = options.linuxDoExpected;
	const bodies = Array.from(doc.querySelectorAll("[data-sf-linux-do-floor]"));
	options.linuxDoComplete = bodies.length == floors.length && bodies.every((body, index) =>
		Number(body.dataset.sfLinuxDoFloor) == floors[index] && (body.textContent.trim() || body.querySelector("img")));
	const savedImages = Array.from(doc.querySelectorAll("[data-sf-linux-do-floor] img"))
		.filter(image => hasOfflineImage(image, options.compressContent));
	if (savedImages.length < images) {
		options.linuxDoImageWarning = warning + " · " + savedImages.length + "/" + images;
		const notice = doc.createElement("p");
		notice.textContent = options.linuxDoImageWarning;
		notice.style.cssText = "color:#892d00;background:#fff1da;padding:12px";
		doc.body.prepend(notice);
	}
}
