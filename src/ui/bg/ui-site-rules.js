/* global browser, document, window */

const section = document.getElementById("siteRules");
const form = section.querySelector("form");
const list = section.querySelector(".site-list");
const status = section.querySelector("output");
const { hostname, directory, selector } = form.elements;
const label = key => browser.i18n.getMessage(key);

section.querySelectorAll("[data-message]").forEach(element => element.textContent = label(element.dataset.message));
directory.placeholder = label("siteDirectoryHint");
form.addEventListener("change", event => event.stopPropagation());
form.addEventListener("submit", async event => {
	event.preventDefault();
	const rule = { hostname: hostname.value, directory: directory.value, selector: selector.value };
	await changeRule({ rule, previous: hostname.readOnly ? hostname.value : null });
});
form.addEventListener("reset", () => {
	hostname.readOnly = false;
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
		details.textContent = [rule.directory && rule.directory + "/", rule.selector || label("siteWholePage")].filter(Boolean).join(" · ");
		const edit = document.createElement("button");
		edit.textContent = label("siteRuleEdit");
		edit.onclick = () => {
			hostname.readOnly = true;
			hostname.value = rule.hostname;
			directory.value = rule.directory;
			selector.value = rule.selector;
			status.textContent = "";
			directory.focus();
		};
		const remove = document.createElement("button");
		remove.textContent = label("siteRuleDelete");
		remove.onclick = () => {
			if (window.confirm(label("optionsDeleteRuleConfirm") + "\n" + rule.hostname)) {
				changeRule({ previous: rule.hostname });
			}
		};
		row.append(name, details, edit, remove);
		list.append(row);
	}
}
