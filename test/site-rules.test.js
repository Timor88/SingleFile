import test from "node:test";
import assert from "node:assert/strict";

const values = {};
globalThis.browser = {
	storage: {
		local: {
			async get(keys) {
				return keys ? Object.fromEntries(keys.map(key => [key, values[key]])) : { ...values };
			},
			async set(data) { Object.assign(values, data); },
			async remove(keys) { keys.forEach(key => delete values[key]); }
		}
	},
	runtime: { sendMessage: async () => {} },
	i18n: { getMessage: key => key },
	tabs: { query: async () => [] }
};
const config = await import("../src/core/bg/config.js");
const change = (rule, previous) => config.onMessage({ method: "config.changeSiteRule", rule, previous });

test("a non-web URL cannot become a site rule for an unrelated hostname", async () => {
	const response = await change({ hostname: "ftp://files.example.com", directory: "articles" });
	assert.equal(response.error, "siteInvalidHost");
});

test("a nested directory applies only to the exact hostname and survives config export and import", async () => {
	const rule = { hostname: "news.example.com", directory: "阅读/资讯", selector: "" };
	await change({ hostname: "https://News.Example.com:8080/story", directory: "阅读/资讯/" });
	assert.deepEqual(await config.getSiteRule("http://news.example.com/next"), rule);
	for (const url of ["https://other.news.example.com/", "https://news.example.com.evil/", "https://elsewhere.test/?news.example.com"]) {
		assert.equal(await config.getSiteRule(url), undefined);
	}
	const saved = await config.onMessage({ method: "config.get" });
	await change(null, rule.hostname);
	assert.equal(await config.getSiteRule("http://news.example.com/"), undefined);
	await config.onMessage({ method: "config.importConfig", config: saved });
	assert.deepEqual(await config.getSiteRule("http://news.example.com/"), rule);
});

test("an invalid directory does not overwrite the previous rule", async () => {
	const hostname = "files.example.com";
	await change({ hostname, directory: "ok" });
	for (const directory of ["/tmp/abc", "C:\\files", "../x", "a/../x", "./x", "dir//name", "~/Desktop", "a/ . /b", "abc?def", "a\nb"]) {
		assert.equal((await change({ hostname, directory }, hostname)).error, "siteInvalidDirectory", directory);
	}
	assert.equal((await config.getSiteRule("https://" + hostname)).directory, "ok");
});

test("two editors saving different sites concurrently keep both rules", async () => {
	const hosts = ["example.org", "other.example.net"];
	await Promise.all(hosts.map(hostname => change({ hostname, directory: "Pages" })));
	for (const hostname of hosts) {
		assert.equal((await config.getSiteRule("https://" + hostname))?.directory, "Pages");
	}
});

test("centering is opt-in per hostname and only applies to CSS captures", async () => {
	const { normalizeSiteRule, prepareSiteCapture } = await import("../src/core/common/site-rules.js");
	const rule = { hostname: "www.v2ex.com", directory: "Topics", selector: "#Main", centerContent: true };
	assert.deepEqual(normalizeSiteRule(rule), rule);
	assert.equal(normalizeSiteRule({ ...rule, selector: "" }).centerContent, undefined);
	assert.equal(normalizeSiteRule({ ...rule, centerContent: false }).centerContent, undefined);
	for (const options of [{ selected: true }, { frameId: 2 }, {}]) {
		prepareSiteCapture(options, rule, true);
		assert.equal(!!options.centerContent, !options.selected && !options.frameId);
	}
});
