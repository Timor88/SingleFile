import { fileURLToPath } from "node:url";

// Observe the core's actual selection on its working document. A preflight
// query on the live tab can disagree after serialization or lazy loading.
const helper = fileURLToPath(new globalThis.URL("./src/core/common/site-rules.js", import.meta.url));

export default {
	name: "single-file-site-selection",
	transform(code, id) {
		if (id.replaceAll("\\", "/").endsWith("/single-file-core/core/index.js")) {
			const query = "selectedElements = Array.from(this.doc.body.querySelectorAll(this.options.selectedElementsSelector));";
			if (code.split(query).length != 2) {
				this.error("Check SingleFile core selectElements() before updating the site selection integration.");
			}
			const hook = "if (this.options.siteSelectorMatched === false) this.options.siteSelectorMatched = filterSiteSelection(selectedElements);";
			return "import { filterSiteSelection } from " + JSON.stringify(helper) + ";\n" + code.replace(query, query + "\n" + hook);
		}
	}
};
