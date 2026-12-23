/* global URL, browser */

export {
	getHostname,
	normalizeSiteRule,
	prepareSiteCapture,
	filterSiteSelection
};

function getHostname(value) {
	try {
		const url = new URL(value);
		if (url.protocol == "https:" || url.protocol == "http:") {
			return url.hostname.toLowerCase().replace(/\.$/, "");
		}
	} catch {
		// ignored
	}
	return "";
}

function normalizeSiteRule({ hostname, directory = "", selector = "", centerContent, linuxDo, linuxDoMaxFloor }) {
	hostname = hostname.trim();
	if (!hostname.includes("://")) {
		hostname = "https://" + hostname;
	}
	if (/^https?:\/\/[^/]*@/i.test(hostname) || !/^https?:\/\/[^/?#\\\s]/i.test(hostname)) {
		throw new Error("siteInvalidHost");
	}
	hostname = getHostname(hostname);
	if (!hostname || hostname.includes("*")) {
		throw new Error("siteInvalidHost");
	}
	directory = directory.trim().replace(/([^/])\/$/, "$1");
	selector = selector.trim();
	if (directory && (directory.startsWith("~") || directory.split("/").some(invalidSegment))) {
		throw new Error("siteInvalidDirectory");
	}
	const complete = hostname == "linux.do" && linuxDo === true;
	if (!directory && !selector && !complete) {
		throw new Error("siteEmptyRule");
	}
	const rule = { hostname, directory, selector };
	if (selector && centerContent === true) {
		rule.centerContent = true;
	}
	if (complete) {
		rule.linuxDo = true;
		if (linuxDoMaxFloor !== undefined && linuxDoMaxFloor !== "") {
			const limit = typeof linuxDoMaxFloor == "string" ? Number(linuxDoMaxFloor) : linuxDoMaxFloor;
			if (!Number.isSafeInteger(limit) || limit < 1) {
				throw new Error("linuxDoInvalidFloor");
			}
			rule.linuxDoMaxFloor = limit;
		}
	}
	return rule;
}

function invalidSegment(part) {
	return !part || part != part.trim() || part.endsWith(".") || /[\\:*?"<>|]/.test(part) ||
		Array.from(part).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) == 127);
}

function prepareSiteCapture(options, rule, backgroundSaveSupported) {
	if (rule?.selector && !options.selected && !options.frameId) {
		options.selectedElementsSelector = rule.selector;
		options.centerContent = rule.centerContent === true;
		options.saveRawPage = false;
	}
	const selector = !options.selected && options.selectedElementsSelector;
	if (selector) {
		options.siteSelectorMatched = false;
	}
	let directory;
	if (rule?.directory && !options.archiveTask && !options.saveToClipboard && !options.sharePage &&
		!options.saveToGDrive && !options.saveToDropbox && !options.saveWithWebDAV && !options.saveWithMCP &&
		!options.saveToGitHub && !options.saveToRestFormApi && !options.saveToS3 && !options.saveWithCompanion) {
		if (!backgroundSaveSupported) {
			throw new Error(browser.i18n.getMessage("siteRuleUnsupported"));
		}
		options.backgroundSave = true;
		options.foregroundSave = false;
		directory = rule.directory;
	}
	return page => {
		if (selector && (!options.siteSelectorMatched || options.selectedElementsSelector != selector)) {
			throw new Error(browser.i18n.getMessage("siteNoMatch") + " " + selector);
		}
		if (directory) {
			page.filename = directory + "/" + page.filename;
		}
		return page;
	};
}

function filterSiteSelection(elements, centerContent) {
	const selected = new Set(elements);
	const ancestors = new Set();
	for (const element of elements) {
		const path = [];
		let parent = element.parentElement;
		while (parent && !selected.has(parent) && !ancestors.has(parent)) {
			path.push(parent);
			parent = parent.parentElement;
		}
		if (!selected.has(parent)) {
			path.forEach(node => ancestors.add(node));
		}
	}
	for (const ancestor of ancestors) {
		for (const child of Array.from(ancestor.childNodes)) {
			if (child.nodeType == 3 && child.textContent.trim()) {
				child.remove();
			}
		}
	}
	if (centerContent && elements.length) {
		// Keep the internal layout of each selected subtree intact.
		for (const ancestor of ancestors) {
			ancestor.setAttribute("data-sf-center", "path");
		}
		for (const element of elements) {
			if (ancestors.has(element.parentElement)) {
				element.setAttribute("data-sf-center", "content");
			}
		}
	}
	return elements.length > 0;
}

// Apply after CSS pruning, on the detached archive only.
export function centerSiteSelection(doc) {
	if (!doc.body.hasAttribute("data-sf-center")) {
		return;
	}
	const style = doc.createElement("style");
	style.textContent = `
		[data-sf-center] {
			margin-left:auto!important; margin-right:auto!important; min-width:0!important;
			float:none!important; left:auto!important; right:auto!important;
		}
		[data-sf-center="path"] {
			display:block!important; width:auto!important; padding-left:0!important; padding-right:0!important;
		}
		body[data-sf-center="path"] { width:min(100% - 32px, 960px)!important }
		:where([data-sf-center="content"]) { max-width:100%; display:block }
		#Wrapper > .content > #Main[data-sf-center] { max-width:770px!important }
	`;
	doc.head.append(style);
}
