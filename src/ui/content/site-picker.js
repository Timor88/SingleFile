/* global browser, document, location, CSS, AbortController, addEventListener, requestAnimationFrame, cancelAnimationFrame */

import { getHostname } from "../../core/common/site-rules.js";
import { showSiteNotice } from "./site-notice.js";

export { openSitePicker, closeSitePicker };

const label = key => browser.i18n.getMessage(key);
let close;

function closeSitePicker() {
	if (close) {
		close();
		close = null;
	}
}

function getSelector(target) {
	const path = [];
	for (let node = target; node && node != document.body; node = node.parentElement) {
		const tag = CSS.escape(node.localName);
		const candidates = [];
		if (node.id) {
			candidates.push("#" + CSS.escape(node.id));
		}
		for (const name of node.classList) {
			if (!/\d{5}|^[a-f0-9]{8,}$/i.test(name)) {
				candidates.push(tag + "." + CSS.escape(name));
			}
		}
		candidates.push(tag);
		for (const candidate of candidates) {
			const selector = [candidate, ...path].join(" > ");
			const matches = document.body.querySelectorAll(selector);
			if (matches.length == 1 && matches[0] == target) {
				return selector;
			}
		}
		const siblings = Array.from(node.parentElement.children).filter(child => child.localName == node.localName);
		path.unshift(siblings.length == 1 ? tag : tag + ":nth-of-type(" + (siblings.indexOf(node) + 1) + ")");
	}
	return "body > " + path.join(" > ");
}

function openSitePicker(rule) {
	closeSitePicker();
	const hostname = getHostname(location.href);
	if (!hostname) {
		throw new Error(label("siteInvalidHost"));
	}
	const host = document.createElement("div");
	host.className = "single-file-ui-element";
	host.style.cssText = "all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important;";
	const root = host.attachShadow({ mode: "closed" });
	const create = (tag, parent, text = "") => {
		const node = document.createElement(tag);
		node.textContent = text;
		parent.append(node);
		return node;
	};
	create("style", root, `
		* { box-sizing:border-box }
		section { pointer-events:auto; position:fixed; top:16px; right:16px; width:min(350px,94vw); padding:16px; max-height:94vh; overflow:auto;
			font:13px/1.5 system-ui,sans-serif; color:#192635; background:white; border-radius:14px; box-shadow:0 5px 36px #13264140; border:1px solid #c2cedc; color-scheme:light }
		section.left { right:auto; left:16px }
		header,footer { display:flex; align-items:center; gap:7px }
		strong { flex:1; font-size:15px; overflow-wrap:anywhere }
		p { color:#526279; margin:6px 0 }
		label[hidden] { display:none }
		label { display:block; margin-top:10px; font-weight:600 }
		input,textarea { display:block; width:100%; padding:8px; margin:4px 0; border:1px solid #c2cedc; border-radius:6px; color:inherit; font:13px/1.5 monospace; direction:ltr }
		input[type=checkbox] { display:inline; width:auto; vertical-align:middle; margin-right:6px }
		textarea { resize:vertical; min-height:56px }
		button { font:inherit; padding:6px 10px; color:#274363; background:#edf2f7; border:none; border-radius:7px; cursor:pointer }
		button:disabled { opacity:.5; cursor:default }
		button:hover { filter:brightness(.95) }
		.primary { margin-inline-start:auto; background:#1263c5; color:white }
		output { display:block; margin:8px 0 12px; color:#07674c }
		.error { color:#b42318 }
		i { position:fixed; pointer-events:none; border:2px solid #009b7e; background:#00b5901a }
		i.hover { border-color:#1263ef; background:#1263ef22 }
	`);
	const marks = create("div", root);
	const highlight = create("i", root);
	highlight.className = "hover";
	highlight.hidden = true;
	const panel = create("section", root);
	panel.dir = label("@@bidi_dir");
	const heading = create("header", panel);
	create("strong", heading, "SingleFile · " + hostname);
	const move = create("button", heading, label("siteRuleMove"));
	move.onclick = () => panel.classList.toggle("left");
	create("p", panel, label("sitePickerHelp"));
	const directory = create("input", create("label", panel, label("siteDirectory")));
	directory.placeholder = label("siteDirectoryHint");
	directory.value = rule?.directory || "";
	const css = create("textarea", create("label", panel, label("siteSelector")));
	css.placeholder = "article, #content";
	css.spellcheck = false;
	css.value = rule?.selector || "";
	const centerRow = create("label", panel);
	const centerContent = create("input", centerRow);
	centerContent.name = "centerContent";
	centerContent.type = "checkbox";
	centerContent.checked = !!rule?.centerContent;
	centerRow.append(label("siteCenterContent"));
	let linuxDo, linuxDoMaxFloor;
	if (hostname == "linux.do") {
		const row = create("label", panel);
		linuxDo = create("input", row);
		linuxDo.type = "checkbox";
		linuxDo.checked = !!rule?.linuxDo;
		linuxDo.onchange = update;
		row.append(label("linuxDoOption"));
		linuxDoMaxFloor = create("input", create("label", panel, label("linuxDoMaxFloor")));
		linuxDoMaxFloor.type = "number";
		linuxDoMaxFloor.min = "1";
		linuxDoMaxFloor.placeholder = label("linuxDoFloorHint");
		linuxDoMaxFloor.value = rule?.linuxDoMaxFloor || "";
		linuxDoMaxFloor.oninput = update;
	}
	const status = create("output", panel);
	status.setAttribute("role", "status");
	const buttons = create("footer", panel);
	const undo = create("button", buttons, label("siteRuleUndo"));
	const cancel = create("button", buttons, label("siteRuleCancel"));
	const save = create("button", buttons, label("siteRuleSave"));
	save.className = "primary";
	document.documentElement.append(host);
	const history = [];
	let matches = [], hovered, frame, pending = false;
	const controller = new AbortController();
	const listenerOptions = { capture: true, signal: controller.signal };
	close = () => {
		controller.abort();
		cancelAnimationFrame(frame);
		host.remove();
	};
	cancel.onclick = closeSitePicker;
	undo.onclick = () => {
		css.value = history.pop();
		update();
	};
	save.onclick = async event => {
		if (!event.isTrusted || !update()) {
			return;
		}
		pending = save.disabled = true;
		try {
			const result = await browser.runtime.sendMessage({
				method: "config.changeSiteRule", previous: hostname,
				rule: { hostname, selector: css.value, centerContent: centerContent.checked, directory: directory.value, linuxDo: linuxDo?.checked, linuxDoMaxFloor: linuxDoMaxFloor?.value }
			});
			if (result.error) {
				error(label(result.error));
			} else {
				closeSitePicker();
				showSiteNotice(label("siteRuleSaved") + " · " + hostname);
			}
		} catch (reason) {
			error(reason.message);
		} finally {
			pending = save.disabled = false;
		}
	};
	css.oninput = directory.oninput = update;
	addEventListener("keydown", event => {
		if (event.key == "Escape") {
			event.preventDefault();
			event.stopImmediatePropagation();
			closeSitePicker();
		}
	}, listenerOptions);
	addEventListener("pointermove", event => {
		hovered = targetOf(event);
		drawSoon();
	}, listenerOptions);
	for (const type of ["pointerdown", "mousedown", "click"]) {
		addEventListener(type, event => {
			if (event.target == host) {
				return;
			}
			event.preventDefault();
			event.stopImmediatePropagation();
			const target = targetOf(event);
			if (event.isTrusted && type == "click" && target && !pending) {
				const selector = getSelector(target);
				if (!css.value.trim() || !matches.includes(target)) {
					history.push(css.value);
					css.value = [css.value.trim(), selector].filter(Boolean).join(",\n");
					update();
				}
			}
		}, listenerOptions);
	}
	addEventListener("scroll", drawSoon, listenerOptions);
	addEventListener("resize", drawSoon, listenerOptions);
	update();

	function targetOf(event) {
		const target = event.shiftKey ? event.target.parentElement : event.target;
		if (target && target != document.body && document.body.contains(target)) {
			return target;
		}
	}

	function drawSoon() {
		if (!frame) {
			frame = requestAnimationFrame(() => {
				frame = null;
				highlight.hidden = !hovered;
				if (hovered) {
					position(highlight, hovered);
				}
				Array.from(marks.children).forEach((mark, index) => position(mark, matches[index]));
			});
		}
	}

	function position(mark, element) {
		const { left, top, width, height } = element.getBoundingClientRect();
		mark.style.cssText = "left:" + left + "px;top:" + top + "px;width:" + width + "px;height:" + height + "px";
	}

	function error(message) {
		status.className = "error";
		status.textContent = message;
		return false;
	}

	function update() {
		undo.disabled = !history.length;
		save.disabled = true;
		status.className = "";
		marks.replaceChildren();
		matches = [];
		if (linuxDoMaxFloor) {
			linuxDoMaxFloor.disabled = linuxDoMaxFloor.parentElement.hidden = !linuxDo.checked;
			if (!linuxDoMaxFloor.validity.valid) {
				return error(label("linuxDoInvalidFloor"));
			}
		}
		const selector = css.value.trim();
		centerContent.disabled = !selector;
		if (selector) {
			try {
				matches = Array.from(document.body.querySelectorAll(selector));
			} catch {
				return error(label("siteInvalidSelector"));
			}
			if (!matches.length) {
				return error(label("siteNoMatch"));
			}
			matches.slice(0, 100).forEach(() => create("i", marks));
			drawSoon();
		}
		status.textContent = selector ? label("siteMatches") + " · " + matches.length : label("siteWholePage");
		save.disabled = pending || !selector && !directory.value.trim() && !linuxDo?.checked;
		return !save.disabled;
	}
}
