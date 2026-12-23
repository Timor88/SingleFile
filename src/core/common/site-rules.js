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

function normalizeSiteRule({ hostname, directory = "", selector = "" }) {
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
	if (!directory && !selector) {
		throw new Error("siteEmptyRule");
	}
	return { hostname, directory, selector };
}

function invalidSegment(part) {
	return !part || part != part.trim() || part.endsWith(".") || /[\\:*?"<>|]/.test(part) ||
		Array.from(part).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) == 127);
}

function prepareSiteCapture(options, rule, backgroundSaveSupported) {
	if (rule?.selector && !options.selected && !options.frameId) {
		options.selectedElementsSelector = rule.selector;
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

function filterSiteSelection(elements) {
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
	return elements.length > 0;
}
