/* global browser, document, window */

import { getHostname } from "../../core/common/site-rules.js";

const section = document.getElementById("siteRules");
const form = section.querySelector("form");
const list = section.querySelector(".site-list");
const actions = document.getElementById("siteRuleActions").content;
const status = section.querySelector("output");
const { hostname, directory, selector, centerContent, linuxDo, linuxDoMaxFloor } = form.elements;
selector.addEventListener("input", () => centerContent.disabled = !selector.value.trim());
linuxDo.addEventListener("change", updateLinuxDo);
hostname.addEventListener("input", updateLinuxDo);

function updateLinuxDo() {
	const input = hostname.value.trim();
	const visible = getHostname(input.includes("://") ? input : "https://" + input) == "linux.do";
	linuxDo.parentElement.hidden = !visible;
	if (!visible) {
		linuxDo.checked = false;
		linuxDoMaxFloor.value = "";
	}
	linuxDoMaxFloor.disabled = linuxDoMaxFloor.parentElement.hidden = !linuxDo.checked;
}
const label = key => browser.i18n.getMessage(key);

section.querySelectorAll("[data-message]").forEach(element => element.textContent = label(element.dataset.message));
directory.placeholder = label("siteDirectoryHint");
linuxDoMaxFloor.placeholder = label("linuxDoFloorHint");
form.addEventListener("change", event => event.stopPropagation());
form.addEventListener("submit", async event => {
	event.preventDefault();
	const rule = { hostname: hostname.value, directory: directory.value, selector: selector.value, centerContent: centerContent.checked, linuxDo: linuxDo.checked, linuxDoMaxFloor: linuxDoMaxFloor.value };
	await changeRule({ rule, previous: hostname.readOnly ? hostname.value : null });
});
form.addEventListener("reset", () => {
	hostname.readOnly = false;
	centerContent.disabled = true;
	linuxDo.parentElement.hidden = true;
	linuxDoMaxFloor.disabled = linuxDoMaxFloor.parentElement.hidden = true;
	status.textContent = "";
});
section.addEventListener("toggle", refresh);
window.addEventListener("focus", refresh);
browser.runtime.onMessage.addListener(message => {
	if (message.method == "options.refreshSiteRules") {
		refresh();
	}
});

export { refresh as refreshSiteRules };

async function changeRule(change) {
	try {
		const result = await browser.runtime.sendMessage({ method: "config.changeSiteRule", ...change });
		if (result.error) {
			status.textContent = label(result.error);
			return;
		}
		form.reset();
		await refresh();
		if (change.rule) {
			status.textContent = label("siteRuleSaved");
		}
	} catch (error) {
		status.textContent = error.message;
	}
}

async function refresh() {
	if (!section.open) {
		return;
	}
	const rules = await browser.runtime.sendMessage({ method: "config.getSiteRules" });
	list.replaceChildren();
	for (const rule of rules.sort((left, right) => left.hostname.localeCompare(right.hostname))) {
		const row = document.createElement("div");
		const name = document.createElement("strong");
		name.textContent = rule.hostname;
		const details = document.createElement("span");
		details.textContent = [rule.directory && rule.directory + "/", rule.selector || (!rule.linuxDo && label("siteWholePage")), rule.centerContent && label("siteCenterContent"), rule.linuxDo && label("linuxDoOption"), rule.linuxDoMaxFloor && label("linuxDoMaxFloor") + " #" + rule.linuxDoMaxFloor].filter(Boolean).join(" · ");
		const [edit, remove] = actions.cloneNode(true).children;
		for (const button of [edit, remove]) {
			button.title = label(button.dataset.action) + " " + rule.hostname;
			button.setAttribute("aria-label", button.title);
		}
		edit.onclick = () => {
			hostname.readOnly = true;
			hostname.value = rule.hostname;
			directory.value = rule.directory;
			selector.value = rule.selector;
			centerContent.checked = !!rule.centerContent;
			centerContent.disabled = !rule.selector;
			linuxDo.checked = !!rule.linuxDo;
			linuxDoMaxFloor.value = rule.linuxDoMaxFloor || "";
			updateLinuxDo();
			status.textContent = "";
			directory.focus();
		};
		remove.onclick = () => {
			if (window.confirm(label("optionsDeleteRuleConfirm") + "\n" + rule.hostname)) {
				changeRule({ previous: rule.hostname });
			}
		};
		row.append(name, details, edit, remove);
		list.append(row);
	}
}
